// One foreground agent per local vault. No secrets in argv, socket names,
// persistent files, system logs or Keychain. Only a single record key crosses IPC.
import AppKit
import Darwin
import Security

enum Failure: Error { case denied }
func require(_ ok: Bool) throws { if !ok { throw Failure.denied } }
let flags = SecCSFlags()
func identity(_ code: SecCode) throws -> Data {
    var info: CFDictionary?
    try require(SecCodeCheckValidity(code, flags, nil) == errSecSuccess)
    var ref: SecStaticCode?
    try require(SecCodeCopyStaticCode(code, flags, &ref) == errSecSuccess)
    guard let ref else { throw Failure.denied }
    try require(SecCodeCopySigningInformation(ref, flags, &info) == errSecSuccess)
    guard let hash = (info as? [String: Any])?[kSecCodeInfoUnique as String] as? Data,
          !hash.isEmpty else { throw Failure.denied }
    return hash
}
func authenticate(_ fd: Int32) throws {
    var uid = uid_t.max, gid = gid_t.max
    try require(getpeereid(fd, &uid, &gid) == 0 && uid == getuid())
    var token = audit_token_t()
    var length = socklen_t(MemoryLayout.size(ofValue: token))
    try require(getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &length) == 0 &&
        length == MemoryLayout.size(ofValue: token))
    let attrs = [kSecGuestAttributeAudit as String: Data(bytes: &token, count: Int(length))]
    var peer: SecCode?, me: SecCode?
    try require(SecCodeCopyGuestWithAttributes(nil, attrs as CFDictionary, flags, &peer) == errSecSuccess)
    try require(SecCodeCopySelf(flags, &me) == errSecSuccess)
    guard let me, let peer, try identity(peer) == identity(me) else { throw Failure.denied }
}

let path = "pass-agent.sock"
func endpoint(_ fd: Int32, server: Bool) throws {
    var addr = sockaddr_un()
    addr.sun_family = sa_family_t(AF_UNIX)
    addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    withUnsafeMutableBytes(of: &addr.sun_path) { buf in
        path.utf8CString.withUnsafeBytes { buf.copyBytes(from: $0) }
    }
    let size = socklen_t(addr.sun_len)
    let result = withUnsafePointer(to: &addr) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            server ? bind(fd, $0, size) : connect(fd, $0, size)
        }
    }
    try require(result == 0)
}
func configure(_ fd: Int32) throws {
    var timeout = timeval(tv_sec: 0, tv_usec: 350000)
    for option in [SO_RCVTIMEO, SO_SNDTIMEO] {
        try require(setsockopt(fd, SOL_SOCKET, option, &timeout, socklen_t(MemoryLayout<timeval>.size)) == 0)
    }
}
func receive(_ fd: Int32) throws -> Data {
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 1024)
    let deadline = ContinuousClock.now + .milliseconds(400)
    while data.count <= 2048 && ContinuousClock.now < deadline {
        let n = read(fd, &buffer, buffer.count)
        if n == 0 { return data }
        try require(n > 0)
        data.append(contentsOf: buffer.prefix(n))
    }
    throw Failure.denied
}
func sendData(_ fd: Int32, _ data: Data) throws {
    try require(!data.isEmpty && data.count <= 2048)
    try data.withUnsafeBytes { try require(write(fd, $0.baseAddress, $0.count) == $0.count) }
}

struct Scope: Codable, Equatable {
    let host: String
    let binding: String
}
struct Grant: Codable {
    let id: String
    let key: String
    let snapshot: String
}
struct Message: Decodable {
    let action: String
    let code: String?
    let target: Scope?
    let grant: Grant?
    let owner: Int32?
}
struct Entry {
    let target: Scope
    let grant: Grant?
    let owner: Int32?
    let generation: UInt64?
    let deadline: ContinuousClock.Instant
    let until: Int64
    init(_ target: Scope, _ grant: Grant?, _ owner: Int32?) {
        self.target = target
        self.grant = grant
        self.owner = owner
        generation = grant == nil ? nil : vaultGeneration()
        let seconds = grant == nil ? 180 : 300
        deadline = .now + .seconds(seconds)
        until = now() + Int64(seconds * 1000)
    }
    var live: Bool {
        .now < deadline && now() < until &&
        (grant == nil || (generation != nil && generation == vaultGeneration())) &&
        (owner.map { $0 > 1 && kill($0, 0) == 0 } ?? true)
    }
}
func vaultGeneration() -> UInt64? {
    var st = stat()
    guard lstat("vault", &st) == 0, st.st_mode & S_IFMT == S_IFREG, st.st_uid == getuid(),
          st.st_nlink == 1, st.st_mode & 0o7777 == 0o600 else { return nil }
    return st.st_ino
}
func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
func desktop() -> Bool {
    guard let session = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
    return session[kCGSessionOnConsoleKey] as? Bool == true &&
        session[kCGSessionLoginDoneKey] as? Bool == true &&
        session[kCGSessionUserIDKey] as? uid_t == getuid() &&
        session["CGSSessionScreenIsLocked"] as? Bool != true
}
func hex(_ value: String, _ count: Int) -> Bool {
    value.utf8.count == count && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
}
final class Agent {
    var records = [String: Entry]()
    var receipts = [String: String]()
    func clear() { records.removeAll(); receipts.removeAll() }
    func prune() {
        records = records.filter { $0.value.live }
        receipts = receipts.filter { records[$0.value] != nil && records[$0.value]?.grant == nil }
    }
    func perform(_ message: Message) throws -> [String: Any] {
        guard desktop() else { clear(); throw Failure.denied }
        prune()
        let ok = ["ok": true]
        if message.action == "ping" { return ok }
        if message.action == "lock" { clear(); return ok }
        if message.action == "pending" {
            guard let scope = message.target, scope.host == "codex",
                  let code = receipts[scope.binding], let row = records[code],
                  row.target == scope && row.grant == nil else { throw Failure.denied }
            return ["code": code]
        }
        guard let code = message.code, hex(code, 32) else { throw Failure.denied }
        if message.action == "request" {
            guard let scope = message.target, ["dsh","opencode","codex"].contains(scope.host),
                  hex(scope.binding, 64), records[code] == nil, records.count < 256 else { throw Failure.denied }
            let entry = Entry(scope, nil, message.owner)
            try require(entry.live)
            records[code] = entry
            if scope.host == "codex" { receipts[scope.binding] = code }
            return ok
        }
        if message.action == "revoke" { return ["revoked": records.removeValue(forKey: code) != nil] }
        if message.action == "clear", records[code] == nil,
           let scope = message.target, scope.host == "opencode", hex(scope.binding, 64) {
            return ["absent": true]
        }
        guard let row = records[code], row.live else { throw Failure.denied }
        if message.action == "preflight" && row.grant == nil {
            return ["host": row.target.host, "binding": row.target.binding, "until": row.until]
        }
        try require(row.target == message.target)
        if message.action == "clear" { records.removeValue(forKey: code); return ok }
        if message.action == "approve" {
            guard row.grant == nil, let grant = message.grant,
                  hex(grant.id, 32), hex(grant.snapshot, 64),
                  Data(base64Encoded: grant.key)?.count == 32 else { throw Failure.denied }
            let approved = Entry(row.target, grant, row.owner)
            try require(approved.live)
            records[code] = approved
            return ok
        }
        guard let grant = row.grant else { throw Failure.denied }
        if message.action == "status" { return ["until": row.until, "snapshot": grant.snapshot] }
        if row.target.host == "dsh" { try require(message.action == "read") }
        else {
            try require(message.action == "consume")
            records.removeValue(forKey: code)
        }
        return ["id": grant.id, "key": grant.key, "snapshot": grant.snapshot, "until": row.until]
    }
}

func serve(_ fd: Int32) throws {
    let lock = open("agent.lock", O_EXLOCK | O_NONBLOCK | O_RDWR | O_CREAT | O_NOFOLLOW, 0o600)
    try require(lock >= 0)
    defer { close(lock) }
    var st = stat(), volume = statfs()
    try require(fstat(lock, &st) == 0 && st.st_mode & S_IFMT == S_IFREG &&
        st.st_nlink == 1 && st.st_uid == getuid() && st.st_mode & 0o7777 == 0o600)
    try require(fstatfs(lock, &volume) == 0 && volume.f_flags & UInt32(MNT_LOCAL) != 0 &&
        volume.f_flags & UInt32(MNT_RDONLY | MNT_REMOVABLE | MNT_IGNORE_OWNERSHIP) == 0)
    try require(withUnsafeBytes(of: volume.f_fstypename) { $0.starts(with: "apfs\0".utf8) })
    errno = 0
    if let acl = acl_get_fd_np(lock, ACL_TYPE_EXTENDED) {
        acl_free(UnsafeMutableRawPointer(acl))
        throw Failure.denied
    }
    try require(errno == ENOENT && desktop())
    // setup may have replaced the binary while this process was starting.
    // Check again under the lifetime lock before touching the socket.
    var installed: SecStaticCode?, running: SecCode?
    let file = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("PassAgent")
    try require(SecStaticCodeCreateWithPath(file as CFURL, flags, &installed) == errSecSuccess)
    try require(SecCodeCopySelf(flags, &running) == errSecSuccess)
    guard let installed, let running else { throw Failure.denied }
    var info: CFDictionary?
    try require(SecStaticCodeCheckValidity(installed, flags, nil) == errSecSuccess)
    try require(SecCodeCopySigningInformation(installed, flags, &info) == errSecSuccess)
    let active = try identity(running)
    try require((info as? [String: Any])?[kSecCodeInfoUnique as String] as? Data == active)
    var stale = stat()
    if lstat(path, &stale) == 0 {
        try require(stale.st_mode & S_IFMT == S_IFSOCK && stale.st_uid == getuid() && unlink(path) == 0)
    } else { try require(errno == ENOENT) }
    try endpoint(fd, server: true)
    try require(listen(fd, 16) == 0)
    let agent = Agent()
    let center = NSWorkspace.shared.notificationCenter
    for event in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification,
                  NSWorkspace.screensDidSleepNotification] {
        center.addObserver(forName: event, object: nil, queue: .main) { _ in agent.clear() }
    }
    DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.screenIsLocked"),
        object: nil, queue: .main) { _ in agent.clear() }
    try require(fcntl(fd, F_SETFL, O_NONBLOCK) == 0)
    // Keep blocking I/O away from screen lock and power notifications.
    // State transitions are serialized on the main queue.
    let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: DispatchQueue(label: "pass.ipc"))
    source.setEventHandler {
        let client = accept(fd, nil, nil)
        guard client >= 0 else { return }
        defer { close(client) }
        do {
            try require(fcntl(client, F_SETFL, 0) == 0)
            try configure(client)
            try authenticate(client)
            let message = try JSONDecoder().decode(Message.self, from: receive(client))
            let response = try DispatchQueue.main.sync { try agent.perform(message) }
            try sendData(client, JSONSerialization.data(withJSONObject: response))
        } catch { /* EOF means denied. Never log caller data. */ }
    }
    source.resume()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now(), repeating: .seconds(1))
    timer.setEventHandler {
        if !desktop() { agent.clear() }
        agent.prune()
    }
    timer.resume()
    print("Pass agent ready"); fflush(stdout)
    withExtendedLifetime((source, timer)) { RunLoop.main.run() }
}
do {
    umask(0o077)
    signal(SIGPIPE, SIG_IGN)
    var limit = rlimit(rlim_cur: 0, rlim_max: 0)
    try require(setrlimit(RLIMIT_CORE, &limit) == 0)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    try require(fd >= 0)
    if CommandLine.arguments == [CommandLine.arguments[0], "serve"] {
        try serve(fd)
    } else {
        try require(CommandLine.arguments.count == 1)
        let input = try receive(STDIN_FILENO)
        try configure(fd)
        try endpoint(fd, server: false)
        try authenticate(fd)
        try sendData(fd, input)
        try require(shutdown(fd, SHUT_WR) == 0)
        try sendData(STDOUT_FILENO, receive(fd))
    }
} catch { exit(1) }
