import MESSAGES from './portugueseMessages.json';
import { translator } from './messageTranslator';

/**
 * What the server says in English (upstream's modules), in Portuguese:
 * security findings, Config Health, Change Guard, common errors. A message
 * that isn't in portugueseMessages.json stays in English.
 */
export const toPortuguese = translator(Object.entries(MESSAGES));

/**
 * The fields of an answer that hold such messages. Names, comments and other
 * text people typed are in other fields and are never looked at.
 */
export const MESSAGE_FIELDS: ReadonlySet<string> = new Set([
  'error', 'title', 'detail', 'details', 'remediation', 'reason', 'reasons', 'summary', 'label', 'cost', 'what', 'why',
  'warning', 'warnings', 'note', 'notes', 'step', 'steps', 'description', 'action_label', 'evidence',
]);
