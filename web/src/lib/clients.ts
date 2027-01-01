export interface ClientGuide {
  id: string;
  label: string;
  /** Läuft in der Cloud des Anbieters und braucht daher eine öffentliche HTTPS-Adresse. */
  cloud?: boolean;
  text: string;
  code?: string;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function clientGuides(url: string, key: string | null): ClientGuide[] {
  const headers = key ? { headers: { Authorization: `Bearer ${key}` } } : {};
  const signIn = key ? ' Bei der Anmeldung gibst du deinen Mnemo-Schlüssel ein.' : '';

  return [
    {
      id: 'muse',
      label: 'Meta Muse',
      cloud: true,
      text: `Schick Muse diese Nachricht. Zeigt deine App unter Einstellungen → Connectors ein Feld für eigene Connectors, kannst du die Adresse auch dort eintragen.${signIn}`,
      code: `Verbinde dich mit meinem MCP-Server: ${url}`,
    },
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      cloud: true,
      text: `Füge in den Einstellungen einen eigenen MCP-Server mit dieser Adresse hinzu. Je nach Konto musst du vorher den Entwicklermodus einschalten. Authentifizierung: ${key ? 'OAuth' : 'keine'}.${signIn}`,
      code: url,
    },
    {
      id: 'claude',
      label: 'Claude',
      cloud: true,
      text: `Öffne Einstellungen → Connectors, füge einen eigenen Connector hinzu und trage diese Adresse ein.${signIn}`,
      code: url,
    },
    {
      id: 'claude-code',
      label: 'Claude Code',
      text: 'Im Terminal ausführen:',
      code: `claude mcp add --transport http mnemo ${url}${key ? ` --header "Authorization: Bearer ${key}"` : ''}`,
    },
    {
      id: 'codex',
      label: 'Codex',
      text: 'In ~/.codex/config.toml eintragen:',
      code: `[mcp_servers.mnemo]\nurl = "${url}"${key ? `\nhttp_headers = { Authorization = "Bearer ${key}" }` : ''}`,
    },
    {
      id: 'cursor',
      label: 'Cursor',
      text: 'In ~/.cursor/mcp.json eintragen:',
      code: json({ mcpServers: { mnemo: { url, ...headers } } }),
    },
    {
      id: 'vscode',
      label: 'VS Code',
      text: 'In .vscode/mcp.json eintragen:',
      code: json({ servers: { mnemo: { type: 'http', url, ...headers } } }),
    },
    {
      id: 'other',
      label: 'Andere',
      text: `Jeder Client mit Streamable HTTP braucht nur die Adresse oben${key ? ' und meldet sich per OAuth, Bearer-Token oder X-API-Key an' : ''}. Kann ein Client nur lokale Befehle starten, hilft diese Brücke:`,
      code: json({
        mcpServers: {
          mnemo: {
            command: 'npx',
            args: ['-y', 'mcp-remote', url, ...(key ? ['--header', `Authorization: Bearer ${key}`] : [])],
          },
        },
      }),
    },
  ];
}
