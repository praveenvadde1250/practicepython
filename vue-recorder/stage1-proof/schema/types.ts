// Stage 1 subset of the Stage 0 test-definition schema (v1.0).

export type LocatorSpec =
  | { strategy: 'role'; role: string; name: string; exact: true }
  | { strategy: 'label'; text: string; exact: true }
  | { strategy: 'testId'; value: string; kendoWrapper?: string }
  | { strategy: 'placeholder'; text: string; exact: true }
  | { strategy: 'text'; text: string; exact: true }
  | { strategy: 'css'; css: string };

export type Strength = 'strong' | 'ok' | 'weak';

export interface ElementDef {
  kind: string;
  description: string;
  locators: LocatorSpec[];
  strength: Strength;
  warnings: string[];
}

export interface PagesFile {
  schemaVersion: '1.0';
  page: string;
  elements: Record<string, ElementDef>;
}

export interface AssertSpec {
  kind: 'visible' | 'text' | 'containsText' | 'value' | 'url' | 'gridRowExists';
  expected?: string;
}

export interface Step {
  id: string;
  action: 'goto' | 'click' | 'fill' | 'kendo.select' | 'kendo.gridAction' | 'assert';
  label?: string;
  element?: string;
  url?: string;
  value?: string;
  row?: { column: string; equals: string };
  column?: string | null;
  cellAction?: 'click' | 'clickButton';
  button?: string | null;
  assert?: AssertSpec;
  recorded?: { at: string; url: string };
}

export interface TestDef {
  schemaVersion: '1.0';
  id: string;
  name: string;
  variables?: Record<string, { value?: string; fromEnv?: string; secret?: boolean }>;
  steps: Step[];
}
