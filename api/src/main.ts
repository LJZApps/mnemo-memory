import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyStatic from '@fastify/static';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { AppModule } from './app.module';
import { AuthService } from './auth/auth.service';
import { originAllowed } from './auth/http';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }),
  );

  // Schließt die Datenbank sauber, wenn der Container gestoppt wird.
  app.enableShutdownHooks();

  const fastify = app.getHttpAdapter().getInstance();

  // Browser-Clients brauchen CORS, aber nur für MCP und OAuth, nie für die Verwaltungs-API.
  const auth = app.get(AuthService);
  fastify.addHook('onRequest', async (req: any, reply: any) => {
    const path = req.url.split('?')[0];
    if (!req.headers.origin || !/^\/(mcp$|\.well-known\/|oauth\/(register|token)$)/.test(path)) return;
    if (!originAllowed(req, auth.isProtected())) return;
    reply.header('Access-Control-Allow-Origin', req.headers.origin).header('Vary', 'Origin');
    reply.header('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
    if (req.method === 'OPTIONS') {
      reply.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      reply.header('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
      return reply.code(204).send();
    }
  });

  const webDist = path.resolve(process.cwd(), '../web/dist');
  const indexHtmlPath = path.join(webDist, 'index.html');
  if (fs.existsSync(webDist)) {
    await fastify.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: true,
    });

    fastify.get('/', (_req: any, reply: any) => {
      reply.type('text/html').send(fs.readFileSync(indexHtmlPath, 'utf-8'));
    });
  }

  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port, '0.0.0.0');
  console.log(`Mnemo läuft auf http://localhost:${port} (MCP: /mcp)`);
}

bootstrap();
