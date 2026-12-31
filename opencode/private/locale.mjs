// Preserve Chinese prompts for C locale and existing unattended fixtures.
export const msg = (zh, en) => /^en(?:$|[-_.])/i.test(process.env.FUNDLIX_PASS_LANG || process.env.LANG || '') ? en : zh;
