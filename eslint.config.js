import { isBuiltin } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const SOURCE = join(import.meta.dirname, 'src');

const CHINESE_LITERALS = [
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
];

const LAYERS = {
  shared: [],
  lib: ['shared', 'guard', 'node:'],
  guard: ['shared', 'lib', 'node:'],
  map: ['shared', 'lib', 'node:'],
  preload: ['shared', 'electron'],
  renderer: ['shared'],
};

const layerOf = (file, specifier) => {
  if (specifier === 'electron' || specifier.startsWith('electron/')) return 'electron';
  if (isBuiltin(specifier)) return 'node:';
  const alias = /^@(shared|lib)(\/.*)?$/.exec(specifier);
  if (!alias && !specifier.startsWith('.')) return null;
  const target = alias ? join(SOURCE, alias[1], alias[2] ?? '') : resolve(dirname(file), specifier);
  const [layer] = relative(SOURCE, target).split(sep);
  return layer;
};

const layersRule = {
  meta: { type: 'problem', messages: { crossed: '{{from}} 不可以引用 {{to}}' }, schema: [] },
  create(context) {
    const [from] = relative(SOURCE, context.filename).split(sep);
    const allowed = LAYERS[from];
    if (!allowed) return {};
    const check = source => {
      if (typeof source?.value !== 'string') return;
      const to = layerOf(context.filename, source.value);
      if (to !== null && to !== from && !allowed.includes(to))
        context.report({ node: source, messageId: 'crossed', data: { from, to } });
    };
    return {
      ImportDeclaration: node => check(node.source),
      ExportNamedDeclaration: node => check(node.source),
      ExportAllDeclaration: node => check(node.source),
      ImportExpression: node => check(node.source),
      TSImportType: node => check(node.source ?? node.argument?.literal),
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      'out/',
      'dist/',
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
        projectService: { allowDefaultProject: ['eslint.config.js', 'tests/e2e/*.cjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
      'no-empty': 'error',
      eqeqeq: 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/shared/i18n/**'],
    rules: {
      'no-restricted-syntax': ['error', ...CHINESE_LITERALS],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { project: { rules: { layers: layersRule } } },
    rules: { 'project/layers': 'error' },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules, 'react-hooks/incompatible-library': 'off' },
  },
  {
    files: ['tests/**'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
  { files: ['eslint.config.js', 'tests/e2e/*.cjs'], ...tseslint.configs.disableTypeChecked },
  { files: ['tests/e2e/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
);
