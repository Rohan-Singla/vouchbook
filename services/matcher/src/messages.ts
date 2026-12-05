/** Text a wallet signs to cancel one order off chain (the matcher stops matching it). */
export const cancelMessage = (nonce: string) => `Vouchbook cancel\nnonce ${nonce}`;
