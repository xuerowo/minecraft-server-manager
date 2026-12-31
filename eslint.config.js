import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const layer = (files, forbidden, message) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ group: forbidden, message }] }] },
});

export default tseslint.config(
  {
    ignores: [
      'out/',
      'release/',
      'node_modules/',
      'servers/',
      'backups/',
      'agent-work/',
      '地圖備份/',
    ],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'no-empty': 'error',
      eqeqeq: 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/shared/i18n/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/[\\u4e00-\\u9fff]/]',
          message: '介面文字請放進 src/shared/i18n',
        },
        {
          selector: 'TemplateElement[value.raw=/[\\u4e00-\\u9fff]/]',
          message: '介面文字請放進 src/shared/i18n',
        },
        {
          selector: 'JSXText[value=/[\\u4e00-\\u9fff]/]',
          message: '介面文字請放進 src/shared/i18n',
        },
      ],
    },
  },
  layer(
    ['src/shared/**'],
    ['electron', 'node:*', '**/main/**', '**/renderer/**', '@lib/*'],
    'shared 只能放純資料與型別',
  ),
  layer(
    ['src/lib/**'],
    ['electron', '**/main/**', '**/renderer/**'],
    'lib 不可依賴 Electron 或上層',
  ),
  layer(
    ['src/renderer/**'],
    ['electron', 'node:*', '**/main/**', '@lib/*'],
    '渲染端只能透過 window.worldstead 溝通',
  ),
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['tests/**'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
  { files: ['eslint.config.js'], ...tseslint.configs.disableTypeChecked },
);
