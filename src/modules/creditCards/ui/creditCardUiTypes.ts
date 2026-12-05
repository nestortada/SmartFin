export type CreditCardsPalette = {
  background: string;
  border: string;
  card: string;
  cardStrong: string;
  danger: string;
  dangerSoft: string;
  inverseText: string;
  muted: string;
  primary: string;
  primaryStrong: string;
  secondary: string;
  surface: string;
  tertiary: string;
  text: string;
};

export type CreditCardFormMode = 'create' | 'edit';

export type CreditCardFormState = {
  annualEffectiveInterestRate: string;
  bankName: string;
  closingDay: string;
  creditLimit: string;
  /** F1 (precision b): the stored fee had more than two decimals; an empty field is not accepted until one is typed. */
  invalidStoredManagementFee?: boolean;
  /** F3: the stored limit is 0 or not exact; the field starts empty and asks for a valid limit. */
  invalidStoredLimit?: boolean;
  lastFourDigits: string;
  managementFee: string;
  name: string;
  paymentDay: string;
};

export const EMPTY_FORM_STATE: CreditCardFormState = {
  annualEffectiveInterestRate: '',
  bankName: '',
  closingDay: '',
  creditLimit: '',
  lastFourDigits: '',
  managementFee: '',
  name: '',
  paymentDay: '',
};
