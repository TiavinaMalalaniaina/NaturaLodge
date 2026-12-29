// 32 caractères (256 est un multiple de 32 : aucun biais), sans ceux qu'on confond à l'oral ou à l'écrit.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789i';

// Dicté ou recopié par un employé : trois blocs courts, sans majuscules.
export function generateTempPassword(): string {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => ALPHABET[byte % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}
