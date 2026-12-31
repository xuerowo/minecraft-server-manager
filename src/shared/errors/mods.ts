export type ModErrorCode =
  | 'mod-not-found'
  | 'mod-plan-blocked'
  | 'mod-unreadable'
  | 'mod-wrong-version'
  | 'mod-dependency-missing'
  | 'mod-incompatible'
  | 'mod-duplicate'
  | 'mod-needed-by'
  | 'mod-restore-pending'
  | 'mod-client-none'
  | 'mod-client-unresolved';
