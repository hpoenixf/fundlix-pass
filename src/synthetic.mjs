import { publicFixtureKeyProvider } from './security/sealed.mjs';

// Public demonstration binding shared by the CLI, MCP and SDK examples.
// It is not a secret store, real account or production key provider.
export function syntheticPassOptions(directory, ownerId) {
  return {
    mode: 'synthetic',
    directory,
    ownerId,
    keyId: 'fixture-key-cli',
    keyProvider: publicFixtureKeyProvider
  };
}
