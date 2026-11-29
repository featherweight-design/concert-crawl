'use client';

// A new password with its live strength panel: sign-up's password and the reset step of `/sign-in/forgot`. The field's
// own error line moves into the panel (under the meter, above the guides), so `aria-describedby` names the panel's ids.

import type { ComponentProps, FocusEvent } from 'react';
import { PasswordField } from './AuthField';
import { StrengthPanel, strengthDescribedBy } from './StrengthPanel';
import { usePasswordStrength } from './use-password-strength';

type Props = Omit<
  ComponentProps<typeof PasswordField>,
  'hint' | 'note' | 'describedBy' | 'value'
> & {
  value: string;
  /** The person's own words for the estimator (the email). */
  inputs: readonly string[];
  /**
   * The form is making the account: the panel steps aside, as in The 99, unless an error line shows (a refusal keeps its
   * panel, so the line stays beside the guides).
   */
  making?: boolean;
};

export function NewPasswordField({
  value,
  inputs,
  error,
  onFocus,
  making = false,
  ...rest
}: Props) {
  const { reading, live, prime } = usePasswordStrength(value, inputs, !!error);
  const shown = !!error || !making;
  return (
    <PasswordField
      {...rest}
      value={value}
      error={error}
      onFocus={(evt: FocusEvent<HTMLInputElement>) => {
        prime();
        onFocus?.(evt);
      }}
      describedBy={shown ? strengthDescribedBy(error) : undefined}
      note={
        shown ? (
          <StrengthPanel reading={reading} line={error} live={live} />
        ) : null
      }
    />
  );
}
