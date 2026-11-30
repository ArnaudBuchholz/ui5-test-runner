import { ui5source } from './ui5Source.js';
import { checkValidator, noBooleans, noIntegers } from './checkValidator.test.js';

checkValidator({
  validator: ui5source,
  option: {
    description: 'ui5 source option',
    name: 'ui5',
    type: 'ui5-source'
  },
  valid: [
    { value: 'https://ui5.sap.com/1.120.0' },
    { value: 'http://localhost:8080' },
    { value: '1.120.0' },
    { value: '1.120' }
  ],
  invalid: [
    ...noBooleans,
    ...noIntegers,
    { value: 'not-a-url-or-version' },
    { value: 'https://' }
  ]
});
