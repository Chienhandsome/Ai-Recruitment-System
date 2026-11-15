import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaClientExceptionFilter } from './prisma-client-exception.filter';

describe('PrismaClientExceptionFilter', () => {
  const filter = new PrismaClientExceptionFilter();

  function createHost() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;

    return { host, status, json };
  }

  function knownError(code: string, message: string, meta?: Record<string, unknown>) {
    return new Prisma.PrismaClientKnownRequestError(message, {
      code,
      clientVersion: 'test',
      meta,
    });
  }

  it.each([
    ['P2021', 'The table `public.job_languages` does not exist in the current database.'],
    ['P2022', 'The column `educations.gpa` does not exist in the current database.'],
  ])('maps schema drift error %s to 500 Internal Server Error', (code, message) => {
    const { host, status, json } = createHost();

    filter.catch(knownError(code, message), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        error: 'Internal Server Error',
      }),
    );
  });

  it('maps P2002 to 409 Conflict, P2025 to 404 Not Found, and P2003 to 400 Bad Request', () => {
    const conflictHost = createHost();
    filter.catch(knownError('P2002', 'Unique failed', { target: ['email'] }), conflictHost.host);
    expect(conflictHost.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);

    const notFoundHost = createHost();
    filter.catch(knownError('P2025', 'Not found'), notFoundHost.host);
    expect(notFoundHost.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    const fkHost = createHost();
    filter.catch(knownError('P2003', 'FK failed'), fkHost.host);
    expect(fkHost.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
  });
});

