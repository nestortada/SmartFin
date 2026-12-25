module.exports = {
  preset: '@react-native/jest-preset',
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
  // Claude Code worktrees live under .claude/worktrees/ and carry full copies of __tests__/: without this they
  // run as part of this checkout (with Windows paths a positional filter does not exclude them). Both separators.
  testPathIgnorePatterns: ['/node_modules/', '[\\\\/]\\.claude[\\\\/]worktrees[\\\\/]'],
  // The preset pattern plus react-native-vector-icons: it ships ES modules and src/shared/components loads it.
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|react-native-vector-icons)/)'],
  // Keeps versioned evidence under docs/ intact; see the file for SMARTFIN_WRITE_EVIDENCE.
  setupFiles: ['<rootDir>/__tests__/setup/redirectEvidenceWrites.js'],
};
