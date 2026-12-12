// Types for the versioned JSON source of truth (schema version 1.0).
// The JSON Schemas in /schema are the authority; these types mirror them.

export const SCHEMA_VERSION = '1.0';

export type LocatorSpec =
  | { strategy: 'role'; role: string; name: string; exact: true }
  | { strategy: 'label'; text: string; exact: true }
  | { strategy: 'testId'; value: string; kendoWrapper?: string; part?: 'combobox' }
  | { strategy: 'placeholder'; text: string; exact: true }
  | { strategy: 'text'; text: string; exact: true }
  | { strategy: 'css'; css: string };

export type Strength = 'strong' | 'ok' | 'weak';

export type ElementKind =
  | 'element' | 'input' | 'button' | 'checkbox'
  | 'kendo.dropdownlist' | 'kendo.combobox' | 'kendo.multiselect' | 'kendo.datepicker'
  | 'kendo.grid' | 'kendo.window' | 'kendo.dialog';

export interface ElementDef {
  kind: ElementKind;
  description: string;
  locators: LocatorSpec[];
  strength: Strength;
  warnings: string[];
}

export interface PagesFile {
  schemaVersion: string;
  page: string;
  urlPattern?: string;
  elements: Record<string, ElementDef>;
}

export type AssertKind =
  | 'visible' | 'hidden' | 'text' | 'containsText' | 'value' | 'enabled' | 'disabled'
  | 'checked' | 'unchecked' | 'url' | 'gridCell' | 'gridRowExists' | 'gridRowCount';

export interface AssertSpec {
  kind: AssertKind;
  expected?: string;
  timeoutMs?: number;
}

export type Action =
  | 'goto' | 'click' | 'fill' | 'press' | 'check' | 'uncheck' | 'selectOption'
  | 'kendo.select' | 'kendo.multiSelect' | 'kendo.setDate' | 'kendo.gridAction' | 'kendo.dialog'
  | 'assert' | 'custom';

export interface RowKey { column: string; equals: string }

export interface Step {
  id: string;
  action: Action;
  label?: string;
  disabled?: boolean;
  element?: string;
  url?: string;
  value?: string;
  values?: string[];
  key?: string;
  row?: RowKey;
  column?: string | null;
  cellAction?: 'click' | 'clickButton';
  button?: string | null;
  assert?: AssertSpec;
  custom?: { module: string; export: string; args?: Record<string, unknown> };
  recorded?: { at: string; url: string };
}

export interface Group {
  id: string;
  group: string;
  steps: Step[];
}

export type StepOrGroup = Step | Group;

export interface Variable {
  value?: string;
  fromEnv?: string;
  fromData?: string;
  secret?: boolean;
}

export interface TestDef {
  schemaVersion: string;
  id: string;
  name: string;
  description?: string;
  role?: 'test' | 'login';
  tags?: string[];
  variables?: Record<string, Variable>;
  data?: { file: string; rowName?: string };
  steps: StepOrGroup[];
}

export interface Environment {
  baseUrl: string;
  username?: string;
}

export interface ProjectFile {
  schemaVersion: string;
  name: string;
  testIdAttribute: string;
  dateFormat: string;
  defaultEnvironment: string;
  loginTest?: string;
  homePath?: string;
  environments: Record<string, Environment>;
}

export function isGroup(s: StepOrGroup): s is Group {
  return (s as Group).group !== undefined;
}

export function flatSteps(steps: StepOrGroup[]): Step[] {
  return steps.flatMap((s) => (isGroup(s) ? s.steps : [s]));
}
