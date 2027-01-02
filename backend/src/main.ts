import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { resolveJwtSecret } from './auth/jwt-secret';

function corsOrigins(): string[] {
  const extra = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const domain = (process.env.APP_DOMAIN || '').trim();
  const defaults = [
    'http://localhost:5173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'https://pdv.pyrou.com.br',
    'https://www.pdv.pyrou.com.br',
    'https://sistema-pdv.9nb5f0.easypanel.host',
    'https://apps-pyrou-sistema-pdv.9nb5f0.easypanel.host',
  ];
  if (domain) {
    defaults.push(`https://${domain.replace(/^https?:\/\//, '')}`);
  }
  return [...new Set([...defaults, ...extra])];
}

function assertProductionSecrets() {
  if ((process.env.NODE_ENV || '').toLowerCase() !== 'production') return;
  resolveJwtSecret(process.env.JWT_SECRET);
  const dbPassword = (process.env.DB_PASSWORD || '').trim();
  if (!process.env.DATABASE_URL && (!dbPassword || dbPassword === 'pdv_secret')) {
    throw new Error(
      'DB_PASSWORD ausente ou padrão inseguro em produção. Defina a senha no EasyPanel.',
    );
  }
}

async function bootstrap() {
  assertProductionSecrets();
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  const allowed = corsOrigins();
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowed.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  const http = app.getHttpAdapter().getInstance() as {
    disable?: (name: string) => void;
  };
  http.disable?.('x-powered-by');
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`PDV Cashless API rodando em http://localhost:${port}/api/v1`);
}
bootstrap();
