const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const FORWARDED = [
  'client_id',
  'redirect_uri',
  'response_type',
  'code_challenge',
  'code_challenge_method',
  'state',
  'scope',
  'resource',
];

const page = (title: string, body: string) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #161616; --muted: #6b6b6b; --line: #dedede; --bad: #b3261e; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111; --fg: #ededed; --muted: #9a9a9a; --line: #333; --bad: #f2877f; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--fg); font: 15px/1.55 system-ui, sans-serif; }
  main { width: 100%; max-width: 340px; }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; letter-spacing: -.01em; overflow-wrap: anywhere; }
  p { margin: 0 0 24px; color: var(--muted); overflow-wrap: anywhere; }
  label { display: block; margin-bottom: 6px; font-size: 14px; }
  input, button { width: 100%; height: 42px; border-radius: 8px; font: inherit; }
  input { padding: 0 12px; border: 1px solid var(--line); background: none; color: inherit; }
  button { margin-top: 12px; border: 0; background: var(--fg); color: var(--bg); font-weight: 500; cursor: pointer; }
  :focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
  [role=alert] { margin: 8px 0 0; color: var(--bad); font-size: 14px; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

export function consentPage(client: string, redirectUri: string, params: Record<string, unknown>, error?: string): string {
  const hidden = FORWARDED.filter((name) => typeof params[name] === 'string')
    .map((name) => `<input type="hidden" name="${name}" value="${escape(params[name] as string)}">`)
    .join('');
  const url = new URL(redirectUri);
  return page(
    'Mnemo verbinden',
    `<h1>${escape(client)} verbinden</h1>
<p>Die App kann danach Erinnerungen lesen, speichern und löschen. Weiter geht es auf ${escape(url.host || url.protocol)}.</p>
<form method="post" action="/oauth/authorize">${hidden}
<label for="key">Mnemo-Schlüssel</label>
<input id="key" name="key" type="password" autocomplete="off" required autofocus>
${error ? `<div role="alert">${escape(error)}</div>` : ''}
<button>Verbinden</button>
</form>`,
  );
}

export const errorPage = (message: string) => page('Mnemo', `<h1>Verbinden nicht möglich</h1><p>${escape(message)}</p>`);
