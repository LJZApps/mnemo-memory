import { All, Controller, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AuthService } from '../auth/auth.service';
import { baseUrl, originAllowed } from '../auth/http';
import { CareService } from '../memory/care.service';
import { ContinuityService } from '../memory/continuity.service';
import { MemoryEngineService } from '../memory/memory-engine.service';
import { createMcpServer } from './mcp-server';

const ACCEPT = 'application/json, text/event-stream';

const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

/** Zustandsloser Streamable-HTTP-Endpunkt: jede Anfrage bekommt ihren eigenen Server. */
@Controller('mcp')
export class McpController {
  constructor(
    private readonly engine: MemoryEngineService,
    private readonly continuity: ContinuityService,
    private readonly care: CareService,
    private readonly auth: AuthService,
  ) {}

  @All()
  async handle(@Req() req: any, @Res() reply: any) {
    const isProtected = this.auth.isProtected();
    if (!originAllowed(req, isProtected)) {
      return reply.code(403).send(rpcError(-32000, 'Origin not allowed.'));
    }
    const caller = this.auth.identify(req.headers);
    if (!caller) {
      const metadata = `${baseUrl(req)}/.well-known/oauth-protected-resource/mcp`;
      return reply
        .code(401)
        .header('WWW-Authenticate', `Bearer resource_metadata="${metadata}", scope="memory"`)
        .send(rpcError(-32001, 'Unauthorized.'));
    }
    if (req.method !== 'POST') {
      return reply.code(405).header('Allow', 'POST').send(rpcError(-32000, 'Method not allowed.'));
    }

    // Einfache Clients senden keinen vollständigen Accept-Header; das SDK würde sie sonst mit 406 ablehnen.
    req.raw.headers.accept = ACCEPT;
    const raw: string[] = req.raw.rawHeaders;
    const at = raw.findIndex((name, i) => i % 2 === 0 && name.toLowerCase() === 'accept');
    if (at === -1) raw.push('Accept', ACCEPT);
    else raw[at + 1] = ACCEPT;

    const server = createMcpServer(this.engine, this.continuity, this.care, caller);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    for (const [name, value] of Object.entries(reply.getHeaders())) reply.raw.setHeader(name, value as string);
    reply.hijack();
    reply.raw.on('close', () => void server.close());
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      console.error('MCP-Anfrage fehlgeschlagen:', err);
      if (!reply.raw.headersSent) reply.raw.writeHead(500, { 'Content-Type': 'application/json' });
      reply.raw.end(JSON.stringify(rpcError(-32603, 'Internal error.')));
    }
  }
}
