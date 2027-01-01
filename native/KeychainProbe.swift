// Probe only our own random test item. No enumeration, existing item reads,
// default-keychain fallback, access prompt, account credentials or vault data.
import Foundation
import Security
import LocalAuthentication
let auth = LAContext()
auth.interactionNotAllowed = true
let account = UUID().uuidString
let attributes: [String: Any] = [
    kSecUseDataProtectionKeychain as String: true,
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "net.fundlix.pass.disposable-check",
    kSecAttrAccount as String: account,
    kSecAttrSynchronizable as String: false,
    kSecUseAuthenticationContext as String: auth
]
var item = attributes
item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
item[kSecValueData as String] = Data("synthetic".utf8)
let result = SecItemAdd(item as CFDictionary, nil)
guard result == errSecSuccess else {
    print("Data Protection Keychain test add failed with OSStatus", result)
    exit(1)
}
let removed = SecItemDelete(attributes as CFDictionary)
guard removed == errSecSuccess else {
    print("Disposable item cleanup failed with OSStatus", removed)
    exit(2)
}
print("Scoped Data Protection Keychain add and delete passed")
