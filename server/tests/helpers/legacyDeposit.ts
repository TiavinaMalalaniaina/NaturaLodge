import jwt from 'jsonwebtoken';
import { AppError } from '../../src/errors/AppError';
import { receiveDeposit } from '../../src/services/invoice.service';
import { accountId } from './ledger';

type Auth = { Authorization: string };

// Plus aucune route ne crée de facture d'acompte. Pour tester les acomptes déjà émis (déduction au
// visa, avoirs, annulation), on les crée par le service, avec la même forme de réponse que l'ancienne
// route POST /api/invoices/deposit.
export async function legacyDeposit(auth: Auth, bookingId: string, amount: number) {
  const { id, role } = jwt.verify(auth.Authorization.replace(/^Bearer /, ''), process.env.JWT_SECRET!) as { id: string; role: string };
  try {
    const invoice = await receiveDeposit({ bookingId, amount, method: 'CASH', accountId: await accountId('530000') }, id, role);
    return { status: 201, body: JSON.parse(JSON.stringify(invoice)) };
  } catch (err) {
    if (err instanceof AppError) return { status: err.statusCode, body: { error: err.message } };
    throw err;
  }
}
