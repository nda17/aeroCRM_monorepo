import { mailRole } from './mail/mail.config';
import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { EXPORT_EXPOSE_HEADERS } from './exports/export-format';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { parseCrmCustomersCorsAllowedOrigins } from './config/crm-customers-cors.config';
import { CrmCustomersModule } from './crm-customers.module';
import { terminateFailedBootstrap } from './runtime/bootstrap-failure';
import {
	parseCrmCustomersListenHost,
	parseCrmCustomersPort
} from './runtime/crm-customers-runtime.config';

let application: NestExpressApplication | undefined;

async function bootstrap(): Promise<void> {
	const host = parseCrmCustomersListenHost(
		process.env.CRM_CUSTOMERS_LISTEN_HOST,
		process.env.MODE
	);
	const port = parseCrmCustomersPort(process.env.CRM_CUSTOMERS_PORT);
	const origins =
		mailRole() === 'api'
			? parseCrmCustomersCorsAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS)
			: [];
	const app = await NestFactory.create<NestExpressApplication>(
		CrmCustomersModule,
		{ forceCloseConnections: true }
	);
	application = app;
	app.use('/api/v1/crm/customers/imports/inspect', json({ limit: '2mb' }));
	app.use('/api/v1/crm/customers/imports/preview', json({ limit: '2mb' }));
	app.use('/api/v1/crm/customers/imports/resolve', json({ limit: '768kb' }));
	app.use('/api/v1/crm/customers/mail/templates', json({ limit: '2mb' }));
	app.use(
		'/api/v1/crm/customers/mail/mailboxes/:id/folders',
		json({ limit: '2mb' })
	);
	app.use(
		'/api/v1/crm/customers/imports',
		(
			_request: unknown,
			response: import('express').Response,
			next: () => void
		) => {
			response.setHeader('Cache-Control', 'private,no-store');
			next();
		}
	);
	app.useBodyParser('json', { limit: '32kb' });
	app.use(
		'/api/v1/crm/customers/mail',
		(
			_request: unknown,
			response: import('express').Response,
			next: () => void
		) => {
			response.setHeader('Cache-Control', 'private,no-store');
			next();
		}
	);
	app.useGlobalPipes(
		new ValidationPipe({
			transform: true,
			whitelist: true,
			forbidNonWhitelisted: true,
			validationError: { target: false, value: false }
		})
	);

	app.setGlobalPrefix('api/v1', {
		exclude: [
			{
				path: 'internal/v1/crm-customers/mail/intake-source',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/sales-context/search',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/sales-context/preview',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/workspace-closures/fence',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/intake-operations/verify',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/intake-operations/execute',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/intake-operations/read',
				method: RequestMethod.POST
			},
			{
				path: 'internal/v1/crm-customers/intake-operations/close',
				method: RequestMethod.POST
			},
			{ path: 'health/live', method: RequestMethod.GET },
			{ path: 'health/ready', method: RequestMethod.GET },
			{ path: 'health/revision', method: RequestMethod.GET }
		]
	});
	app.enableCors({
		origin: origins,
		credentials: true,
		exposedHeaders:
			'set-cookie, x-request-id, x-correlation-id, ' + EXPORT_EXPOSE_HEADERS
	});
	app.enableShutdownHooks();
	await app.listen(port, host);
	Logger.log(`CRM Customers started host=${host} port=${port}`, 'Bootstrap');
}

void bootstrap().catch(() => {
	Logger.error('CRM Customers bootstrap failed', undefined, 'Bootstrap');
	return terminateFailedBootstrap(application);
});
