import { Prisma } from '@pos/db';
import type { ApiFailure } from '@pos/shared';
import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { ZodError } from 'zod';

import { AppError } from '../lib/errors';

function failure(
  code: ApiFailure['error']['code'],
  message: string,
  details?: unknown,
): ApiFailure {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
  };
}

// Web dan aplikasi menampilkan message apa adanya: sebut aturan pertama yang dilanggar.
function validationMessage(first?: string): string {
  return first ? `Validasi input gagal: ${first}` : 'Validasi input gagal.';
}

export async function registerErrorHandler(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(failure(error.code, error.message, error.details));
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply
        .status(400)
        .send(failure('VALIDATION_ERROR', validationMessage(error.validation[0]?.message), error.validation));
    }

    if (error instanceof ZodError) {
      return reply
        .status(400)
        .send(failure('VALIDATION_ERROR', validationMessage(error.issues[0]?.message), error.flatten()));
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply
          .status(409)
          .send(failure('CONFLICT', 'Data dengan nilai unik yang sama sudah ada.', error.meta));
      }

      if (error.code === 'P2025') {
        return reply
          .status(404)
          .send(failure('NOT_FOUND', 'Data yang diminta tidak ditemukan.', error.meta));
      }

      if (error.code === 'P2003') {
        return reply
          .status(409)
          .send(
            failure(
              'CONFLICT',
              'Data masih digunakan oleh data lain sehingga tidak dapat diubah atau dihapus.',
              error.meta,
            ),
          );
      }

      if (error.code === 'P2034') {
        return reply
          .status(409)
          .send(
            failure(
              'CONFLICT',
              'Terjadi konflik transaksi. Silakan ulangi permintaan Anda.',
              error.meta,
            ),
          );
      }
    }

    if (error instanceof Prisma.PrismaClientValidationError) {
      return reply.status(400).send(failure('VALIDATION_ERROR', 'Data tidak valid.'));
    }

    const fastifyError = error as Error & { statusCode?: number };
    if (fastifyError.statusCode && fastifyError.statusCode < 500) {
      return reply
        .status(fastifyError.statusCode)
        .send(failure('VALIDATION_ERROR', fastifyError.message));
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return reply.status(500).send(failure('INTERNAL_ERROR', 'Terjadi kesalahan pada server.'));
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(failure('NOT_FOUND', `Rute ${request.method} ${request.url} tidak ditemukan.`));
  });
}
