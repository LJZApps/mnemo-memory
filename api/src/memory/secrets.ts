import { BadRequestException } from '@nestjs/common';

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk|pk|rk)[-_](live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{20,}/,
  /\b(ghp|gho|ghs|ghu|github_pat|glpat|xox[abpr]|mn_live|mn_at|mn_rt|mnemo)[-_][A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  // „Passwort: abc12345“, aber nicht „Passwort liegt in 1Password“
  /\b(passwor[dt]|kennwort|passphrase|api[- ]?key|token|secret)\s*(ist|is|lautet|=|:)\s*(?=\S*\d)(?=\S*[a-z])\S{8,}/i,
];

/** Zugangsdaten gehören nicht in ein Gedächtnis, das mehrere Apps lesen. */
export function rejectSecrets(...texts: Array<string | undefined>) {
  if (texts.some((text) => text && SECRETS.some((pattern) => pattern.test(text)))) {
    throw new BadRequestException(
      'This looks like a password or key, so nothing was stored. Store where it is kept instead of the value itself.',
    );
  }
}
