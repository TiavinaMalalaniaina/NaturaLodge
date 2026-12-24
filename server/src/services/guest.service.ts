import { prisma } from '../lib/prisma';
import { NotFoundError } from '../errors/AppError';
import { GuestInput, GuestPaginationParams } from '../validation/guest.schema';

const authorSelect = { select: { id: true, name: true, role: { select: { name: true } } } };

const notesInclude = {
  notes: {
    include: { author: authorSelect },
    orderBy: { createdAt: 'desc' as const },
  },
};

type NoteRow = { author: { id: string; name: string; role: { name: string } } };

// Le rôle est une table : le client attend son nom, pas l'objet.
function presentNote<T extends NoteRow>(note: T) {
  return { ...note, author: { id: note.author.id, name: note.author.name, role: note.author.role.name } };
}

function withPresentedNotes<T extends { notes: NoteRow[] }>(guest: T) {
  return { ...guest, notes: guest.notes.map(presentNote) };
}

export async function list(params: GuestPaginationParams) {
  const { search, status, page, limit } = params;
  const skip = (page - 1) * limit;

  const where = {
    ...(search ? {
      OR: [
        { name:  { contains: search, mode: 'insensitive' as const } },
        { email: { contains: search, mode: 'insensitive' as const } },
      ],
    } : {}),
    ...(status ? { status } : {}),
  };

  // Pas de `notesInclude` ici : Guests.tsx (liste paginée) n'affiche que nom/ville/pays/ancienneté
  // — l'historique de notes (potentiellement long, avec auteur imbriqué) n'est utile que sur
  // GuestProfile.tsx (une fiche à la fois), voir `getById` ci-dessous.
  const [guests, total] = await Promise.all([
    prisma.guest.findMany({ where, orderBy: { name: 'asc' }, skip, take: limit }),
    prisma.guest.count({ where }),
  ]);

  return {
    data: guests,
    meta: {
      total, page, limit,
      totalPages:  Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
  };
}

export async function getById(id: string) {
  const guest = await prisma.guest.findUnique({
    where: { id },
    include: {
      ...notesInclude,
      bookings: {
        include: {
          rooms: {
            include: {
              room: {
                select: {
                  id:           true,
                  number:       true,
                  rateOverride: true,
                  roomType:     { select: { name: true, rate: true } },
                },
              },
            },
          },
        },
        orderBy: { arrival: 'desc' },
      },
    },
  });
  if (!guest) throw new NotFoundError('Client');
  return withPresentedNotes(guest);
}

export async function create(data: GuestInput) {
  return withPresentedNotes(await prisma.guest.create({
    data: { ...data, preferences: data.preferences ?? [] },
    include: notesInclude,
  }));
}

export async function update(id: string, data: Partial<GuestInput>) {
  return withPresentedNotes(await prisma.guest.update({ where: { id }, data, include: notesInclude }));
}

export async function remove(id: string): Promise<void> {
  await prisma.guest.delete({ where: { id } });
}

export async function addNote(guestId: string, content: string, authorId: string) {
  return presentNote(await prisma.guestNote.create({
    data: { content, guestId, authorId },
    include: { author: authorSelect },
  }));
}

export async function removeNote(guestId: string, noteId: string): Promise<void> {
  const note = await prisma.guestNote.findUnique({ where: { id: noteId } });
  if (!note || note.guestId !== guestId) throw new NotFoundError('Note');
  await prisma.guestNote.delete({ where: { id: noteId } });
}
