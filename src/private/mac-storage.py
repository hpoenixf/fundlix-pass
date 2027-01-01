"""Darwin ARM64 read-only FD qualification using Apple libc.
No file contents, paths, ACL entries, or volume identifiers are returned.
"""
import ctypes
import errno
import os
import stat
import struct
import sys

# Apple SDK <sys/attr.h> documents struct attrlist and the variable-length
# attribute result. These constants are API bit flags, not mount type IDs.
# fgetattrlist(2) ATTR_VOL_MOUNTFLAGS and ATTR_VOL_FSTYPENAME are equivalent
# to the flags and type name from statfs(2), bound to the supplied descriptor.
ATTR_VOL_INFO = 0x80000000
ATTR_VOL_MOUNTFLAGS = 0x00004000
ATTR_VOL_FSTYPENAME = 0x00100000
MNT_LOCAL = 0x00001000
MNT_RDONLY = 0x00000001
MNT_IGNORE_OWNERSHIP = 0x00200000
MNT_REMOVABLE = 0x00000200
ACL_TYPE_EXTENDED = 0x00000100

class AttrList(ctypes.Structure):
    _fields_ = [('bitmapcount', ctypes.c_uint16), ('reserved', ctypes.c_uint16),
                ('common', ctypes.c_uint32), ('volume', ctypes.c_uint32),
                ('directory', ctypes.c_uint32), ('file', ctypes.c_uint32),
                ('fork', ctypes.c_uint32)]


def load_libc():
    if sys.platform != 'darwin' or os.uname().machine != 'arm64' or ctypes.sizeof(AttrList) != 24:
        raise RuntimeError('Unsupported native metadata ABI')
    lib = ctypes.CDLL(None, use_errno=True)
    lib.fgetattrlist.argtypes = [ctypes.c_int, ctypes.POINTER(AttrList), ctypes.c_void_p,
                                ctypes.c_size_t, ctypes.c_ulong]
    lib.fgetattrlist.restype = ctypes.c_int
    lib.acl_get_fd_np.argtypes = [ctypes.c_int, ctypes.c_int]
    lib.acl_get_fd_np.restype = ctypes.c_void_p
    lib.acl_free.argtypes = [ctypes.c_void_p]
    lib.acl_free.restype = ctypes.c_int
    lib.acl_get_entry.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)]
    lib.acl_get_tag_type.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_int)]
    return lib


def local_apfs(lib, fd):
    attrs = AttrList(5, 0, 0, ATTR_VOL_INFO | ATTR_VOL_MOUNTFLAGS | ATTR_VOL_FSTYPENAME, 0, 0, 0)
    result = ctypes.create_string_buffer(128)
    if lib.fgetattrlist(fd, ctypes.byref(attrs), result, len(result), 0) != 0:
        return False
    length, flags, offset, count = struct.unpack_from('=IIiI', result.raw)
    # The attrreference starts at byte 8. Require a bounded, complete C string
    # in the variable region after the 16-byte fixed header.
    start = 8 + offset
    if not (16 <= length <= len(result) and start >= 16 and 1 <= count <= 16 and start + count <= length):
        return False
    return (bool(flags & MNT_LOCAL) and not (flags & (MNT_RDONLY | MNT_REMOVABLE | MNT_IGNORE_OWNERSHIP)) and
            result.raw[start:start + count] == b'apfs\0')


def no_acl(lib, fd, home=False):
    ctypes.set_errno(0)
    acl = lib.acl_get_fd_np(fd, ACL_TYPE_EXTENDED)
    result_errno = ctypes.get_errno()
    if acl:
        try:
            if not home:
                return False
            # A standard macOS home has "everyone deny delete". Only a
            # solitary DENY is harmless. Vault objects must have no ACL.
            entry, tag = ctypes.c_void_p(), ctypes.c_int()
            if lib.acl_get_entry(acl, 0, ctypes.byref(entry)) != 0:
                return False
            if lib.acl_get_tag_type(entry, ctypes.byref(tag)) != 0 or tag.value != 2:
                return False
            ctypes.set_errno(0)
            return lib.acl_get_entry(acl, -1, ctypes.byref(entry)) == -1 and ctypes.get_errno() == errno.EINVAL
        finally:
            lib.acl_free(acl)
    # On Darwin, an opened ordinary file/directory without extended ACL
    # returns ENOENT. Do not infer this from EACCES/EINVAL/ENOTSUP, etc.
    return result_errno == errno.ENOENT


def identity(st):
    return st.st_dev, st.st_ino, st.st_uid, st.st_mode, st.st_ctime_ns


def qualify(fd, lib=None, home=False):
    try:
        lib = lib if lib is not None else load_libc()
        before = os.fstat(fd)
        if not (stat.S_ISREG(before.st_mode) or stat.S_ISDIR(before.st_mode)):
            return False
        if not local_apfs(lib, fd) or not no_acl(lib, fd, home):
            return False
        return identity(before) == identity(os.fstat(fd))
    except (OSError, RuntimeError, ValueError, AttributeError, struct.error):
        return False


if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--probe']:
            load_libc()
            sys.exit(0)
        if sys.argv[1:] == ['--read']:
            # HOME, private directory, shared lock, vault, PassAgent. Only
            # HOME can carry the single standard deny entry.
            lib = load_libc()
            sys.exit(0 if all(qualify(fd, lib, home=fd == 3) for fd in range(3, 8)) else 1)
        if sys.argv[1:] in ([], ['--home']):
            sys.exit(0 if qualify(3, home=len(sys.argv) == 2) else 1)
    except Exception:
        # Public callers only receive status. Never print host file metadata.
        pass
    sys.exit(1)
