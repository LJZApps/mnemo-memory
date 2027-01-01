import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { AuthService, type ClientAuthMethod, type OAuthClient } from './auth.service';
import { isArea } from '../memory/areas';
import { consentPage, errorPage } from './consent-page';
import { baseUrl, isLoopback } from './http';

const AUTH_METHODS: ClientAuthMethod[] = ['none', 'client_secret_post', 'client_secret_basic'];

const str = (value: unknown) => (typeof value === 'string' ? value : '');

function validRedirect(value: unknown): boolean {
  try {
    const url = new URL(str(value));
    if (url.hash) return false;
    if (url.protocol === 'http:') return isLoopback(url);
    // https oder ein App-Schema wie cursor://
    return !['javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:'].includes(url.protocol);
  } catch {
    return false;
  }
}

/** Exakter Vergleich; nur bei Loopback-Adressen darf der Port abweichen (RFC 8252). */
function redirectMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  if (!validRedirect(requested)) return false;
  const target = new URL(requested);
  if (!isLoopback(target)) return false;
  return registered.some((entry) => {
    const url = new URL(entry);
    url.port = target.port;
    return isLoopback(url) && url.href === target.href;
  });
}

/** OAuth 2.1 mit PKCE und dynamischer Registrierung, für Clients wie Muse, ChatGPT und Claude. */
@Controller()
export class OAuthController {
  constructor(private readonly auth: AuthService) {}

  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  resourceMetadata(@Req() req: any) {
    const base = baseUrl(req);
    return {
      resource: `${base}/mcp`,
      resource_name: 'Mnemo',
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      scopes_supported: ['memory'],
    };
  }

  @Get(['.well-known/oauth-authorization-server', '.well-known/oauth-authorization-server/mcp'])
  serverMetadata(@Req() req: any) {
    const base = baseUrl(req);
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: AUTH_METHODS,
      scopes_supported: ['memory'],
    };
  }

  @Post('oauth/register')
  register(@Body() body: any, @Res() reply: any) {
    const redirectUris: unknown = body?.redirect_uris;
    if (!Array.isArray(redirectUris) || !redirectUris.length || redirectUris.length > 10 || !redirectUris.every(validRedirect)) {
      return reply.code(400).send({ error: 'invalid_redirect_uri' });
    }
    const authMethod: ClientAuthMethod = body.token_endpoint_auth_method ?? 'client_secret_basic';
    if (!AUTH_METHODS.includes(authMethod)) return reply.code(400).send({ error: 'invalid_client_metadata' });
    const name = str(body.client_name).trim().slice(0, 80) || 'Unbekannte App';
    const { id, clientSecret } = this.auth.registerClient({ name, redirectUris, authMethod });
    return reply.code(201).header('Cache-Control', 'no-store').send({
      client_id: id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      client_name: name,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: authMethod,
    });
  }

  @Get('oauth/authorize')
  showConsent(@Query() query: any, @Res() reply: any) {
    const request = this.checkRequest(query, reply);
    if (request) this.html(reply, 200, consentPage(request.client.name, request.redirectUri, query, this.auth.suggestedAreas(request.client.name)));
  }

  @Post('oauth/authorize')
  consent(@Body() body: any, @Res() reply: any) {
    const request = this.checkRequest(body, reply);
    if (!request) return;
    const areas = [body.areas ?? []].flat().filter(isArea);
    const keyId = this.auth.verifyKey(str(body.key).trim());
    if (!keyId) {
      return this.html(reply, 401, consentPage(request.client.name, request.redirectUri, body, areas, 'Dieser Schlüssel ist ungültig.'));
    }
    this.auth.setAppAreas(this.auth.spaceOfKey(keyId), request.client.name, areas);
    const code = this.auth.issueCode({
      clientId: request.client.id,
      keyId,
      redirectUri: request.redirectUri,
      challenge: str(body.code_challenge),
    });
    this.redirect(reply, request.redirectUri, { code, state: str(body.state) });
  }

  @Post('oauth/token')
  @HttpCode(200)
  token(@Body() body: any, @Req() req: any, @Res() reply: any) {
    reply.header('Cache-Control', 'no-store');
    let clientId = str(body?.client_id);
    let clientSecret = str(body?.client_secret);
    const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (basic) {
      const [id, ...rest] = Buffer.from(basic, 'base64').toString().split(':');
      clientId = safeDecode(id);
      clientSecret = safeDecode(rest.join(':'));
    }
    const client = this.auth.getClient(clientId);
    if (!client || !this.auth.checkClientSecret(client, clientSecret)) {
      return reply.code(401).send({ error: 'invalid_client' });
    }

    let tokens: ReturnType<AuthService['refresh']>;
    if (body.grant_type === 'authorization_code') {
      tokens = this.auth.exchangeCode({
        code: str(body.code),
        clientId,
        redirectUri: str(body.redirect_uri),
        verifier: str(body.code_verifier),
      });
    } else if (body.grant_type === 'refresh_token') {
      tokens = this.auth.refresh(str(body.refresh_token), clientId);
    } else {
      return reply.code(400).send({ error: 'unsupported_grant_type' });
    }
    return tokens ? reply.send(tokens) : reply.code(400).send({ error: 'invalid_grant' });
  }

  /** Fehler vor geprüfter redirect_uri dürfen nie weiterleiten. */
  private checkRequest(params: any, reply: any): { client: OAuthClient; redirectUri: string } | null {
    const client = this.auth.getClient(str(params?.client_id));
    const redirectUri = str(params?.redirect_uri);
    if (!client || !redirectMatches(client.redirectUris, redirectUri)) {
      this.html(reply, 400, errorPage('Diese App ist nicht registriert. Entferne sie dort und verbinde sie neu.'));
      return null;
    }
    const state = str(params.state);
    if (params.response_type !== 'code') {
      this.redirect(reply, redirectUri, { error: 'unsupported_response_type', state });
      return null;
    }
    if (!str(params.code_challenge) || params.code_challenge_method !== 'S256') {
      this.redirect(reply, redirectUri, { error: 'invalid_request', error_description: 'PKCE (S256) required', state });
      return null;
    }
    return { client, redirectUri };
  }

  private redirect(reply: any, target: string, params: Record<string, string>) {
    const url = new URL(target);
    for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
    reply.code(302).header('Location', url.href).header('Cache-Control', 'no-store').send();
  }

  private html(reply: any, status: number, page: string) {
    reply
      .code(status)
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
      .send(page);
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
