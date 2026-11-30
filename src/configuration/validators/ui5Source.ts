import { OptionValidationError } from '../OptionValidationError.js';
import { isLikeAnUrl } from './url.js';
import type { OptionValidator } from './OptionValidator.js';

export const isUi5VersionString = (value: string): boolean =>
  /^\d+\.\d+(\.\d+)?$/.test(value);

export const ui5source: OptionValidator<'ui5-source'> = (option, value) => {
  if (typeof value === 'string' && (isLikeAnUrl(value) || isUi5VersionString(value))) {
    return value;
  }
  throw OptionValidationError.createInvalidValue(option);
};
