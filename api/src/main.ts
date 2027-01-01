import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }),
  );

  const fastify = app.getHttpAdapter().getInstance();

  await fastify.register(fastifyCors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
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
  console.log(`Mnemo NestJS + Fastify API läuft auf http://localhost:${port}`);
}

bootstrap();
