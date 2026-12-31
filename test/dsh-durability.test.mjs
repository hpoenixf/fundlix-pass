// Include filesystem crash/recovery checks in the existing offline Linux CI.
// Actual kernel-keyring tests remain confined to a disposable session.
import '../integrations/dsh/durability.test.mjs';
