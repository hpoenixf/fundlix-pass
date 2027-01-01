#!/usr/bin/env python3
"""Parser and failure semantics for the Darwin metadata bridge, no real data.
The volume mocks are deliberately not physical network/readonly mount tests.
Actual file/ACL/devfs coverage is in the macOS Node durability suite.
"""
import ctypes
import errno
import importlib.util
import pathlib
import struct
import tempfile
import os
import sys
import unittest

assert len(sys.argv) == 2, 'usage: mac-storage.test.py /isolated/test/parent'
parent = pathlib.Path(sys.argv.pop()).resolve(strict=True)
spec = importlib.util.spec_from_file_location('mac_storage', pathlib.Path(__file__).parents[1] / 'src' / 'private' / 'mac-storage.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

class NativeResult:
    def __init__(self, *, flags=bridge.MNT_LOCAL, name=b'apfs\0', length=24, offset=8,
                 count=None, fs_status=0, acl_errno=errno.ENOENT, acl_handle=None):
        self.raw = struct.pack('=IIiI', length, flags, offset, len(name) if count is None else count) + name
        self.fs_status=fs_status; self.acl_errno=acl_errno; self.acl_handle=acl_handle; self.freed=[]
    def fgetattrlist(self, fd, attrs, buf, length, options):
        if not self.fs_status:
            ctypes.memmove(buf, self.raw, len(self.raw))
        return self.fs_status
    def acl_get_fd_np(self, fd, t):
        ctypes.set_errno(self.acl_errno)
        return self.acl_handle
    def acl_free(self, handle):
        self.freed.append(handle); return 0

class BridgeTests(unittest.TestCase):
    def test_exact_apfs_local_writable(self):
        self.assertTrue(bridge.local_apfs(NativeResult(), 3))
    def test_nonlocal_apfs_flags_are_rejected(self):
        self.assertFalse(bridge.local_apfs(NativeResult(flags=0), 3))
    def test_other_filesystem_readonly_removable(self):
        for row in (NativeResult(flags=bridge.MNT_LOCAL|bridge.MNT_IGNORE_OWNERSHIP), NativeResult(name=b'devfs\0'), NativeResult(flags=bridge.MNT_LOCAL|bridge.MNT_RDONLY),
                    NativeResult(flags=bridge.MNT_LOCAL|bridge.MNT_REMOVABLE)):
            self.assertFalse(bridge.local_apfs(row, 3))
    def test_malformed_metadata_or_native_failure(self):
        for row in (NativeResult(length=12), NativeResult(length=129), NativeResult(offset=-1),
                    NativeResult(offset=256), NativeResult(count=0), NativeResult(count=17),
                    NativeResult(name=b'apfs!'), NativeResult(fs_status=-1)):
            self.assertFalse(bridge.local_apfs(row, 3))
    def test_acl_absence_is_exact_and_other_errors_rejected(self):
        self.assertTrue(bridge.no_acl(NativeResult(),3))
        for number in (0,errno.EACCES,errno.EIO,errno.EBADF,errno.EINVAL,errno.ENOTSUP):
            self.assertFalse(bridge.no_acl(NativeResult(acl_errno=number),3))
        with_acl=NativeResult(acl_handle=1)
        self.assertFalse(bridge.no_acl(with_acl,3)); self.assertEqual(with_acl.freed,[1])
    def test_real_qualified_descriptor_and_closed_or_native_error_rejected(self):
        with tempfile.TemporaryDirectory(dir=parent,prefix='bridge-fixture-') as fixture:
            fd=os.open(fixture,os.O_RDONLY|os.O_DIRECTORY)
            try:
                self.assertTrue(bridge.qualify(fd))
                self.assertFalse(bridge.qualify(fd,NativeResult(fs_status=-1)))
                self.assertFalse(bridge.qualify(fd,NativeResult(acl_errno=errno.EIO)))
            finally:
                os.close(fd)
            self.assertFalse(bridge.qualify(fd))

unittest.main()
