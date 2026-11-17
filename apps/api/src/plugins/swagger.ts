import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import { createJsonSchemaTransform } from 'fastify-type-provider-zod';

import { getEnv } from '../env';

export async function registerSwagger(app: FastifyInstance): Promise<void> {
  const env = getEnv();
  const transform = createJsonSchemaTransform({
    skipList: ['/docs', '/docs/', '/docs/json', '/docs/yaml', '/docs/static/*', '/docs/*'],
  });

  await app.register(swagger, {
    transform,
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Kasir CRM HPP API',
        description: 'REST API untuk POS, inventory, meja, pesanan, dan laporan Kopi Sore.',
        version: '1.0.0',
      },
      servers: [
        {
          url: `http://localhost:${env.API_PORT}`,
          description: 'Local development',
        },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
      tags: [
        { name: 'Auth', description: 'Autentikasi staf' },
        { name: 'Store', description: 'Profil dan pengaturan toko' },
        { name: 'Staff', description: 'Manajemen staf' },
        { name: 'Categories', description: 'Kategori produk' },
        { name: 'Ingredients', description: 'Bahan baku dan stok' },
        { name: 'Products', description: 'Produk, resep, dan HPP' },
        { name: 'Modifiers', description: 'Modifier produk' },
        { name: 'Tables', description: 'Meja, QR, dan sesi' },
        { name: 'Orders', description: 'Pesanan dan pembayaran' },
        { name: 'Public', description: 'Endpoint pelanggan tanpa login' },
        { name: 'Dashboard', description: 'Ringkasan beranda' },
        { name: 'Reports', description: 'Laporan penjualan dan stok' },
        { name: 'Channels', description: 'Sinkronisasi kanal' },
        { name: 'Audit', description: 'Audit perubahan sensitif' },
        { name: 'Dev', description: 'Endpoint simulasi non-production' },
      ],
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      persistAuthorization: true,
      docExpansion: 'list',
    },
  });
}
