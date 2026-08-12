// The smallest Electron that runHistory needs: a userData path it can write to.
//
// Read from the environment on every call rather than captured once, so a test
// can point successive loads at different directories.
export const app = {
  getPath: (name) => {
    if (name !== 'userData') throw new Error(`the stub only knows userData, not ${name}`);
    const dir = process.env.KRYPT_TEST_USERDATA;
    if (!dir) throw new Error('KRYPT_TEST_USERDATA is not set');
    return dir;
  },
  getName: () => 'Krypt Poker+ (test)',
  getVersion: () => '0.0.0-test',
};
