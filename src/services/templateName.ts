export const INVALID_TEMPLATE_NAME_MESSAGE = "模板名非法，只允许字母、数字、-、_";

const TEMPLATE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export function isValidTemplateName(name: string): boolean {
  return TEMPLATE_NAME_PATTERN.test(name);
}

export function validateTemplateName(name: string): void {
  if (!isValidTemplateName(name)) {
    throw new Error(INVALID_TEMPLATE_NAME_MESSAGE);
  }
}
