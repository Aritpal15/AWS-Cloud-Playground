import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextInput } from '@design';

describe('Field wiring', () => {
  it('names the control with the label and links the hint', () => {
    render(<TextInput label="Bucket name" hint="Lowercase letters, digits and hyphens" />);

    const input = screen.getByLabelText('Bucket name');
    const hint = screen.getByText('Lowercase letters, digits and hyphens');

    expect(input).toHaveAccessibleName('Bucket name');
    expect(input).toHaveAttribute('aria-describedby', hint.id);
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('marks the control invalid and points at the error when validation fails', () => {
    render(
      <TextInput
        label="Bucket name"
        hint="Lowercase letters, digits and hyphens"
        error="Bucket names must be between 3 and 63 characters"
      />,
    );

    const input = screen.getByLabelText('Bucket name');
    const error = screen.getByRole('alert');

    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toContain(error.id);
    expect(error).toHaveTextContent('Bucket names must be between 3 and 63 characters');
  });

  it('describes the control with both the hint and the error', () => {
    render(<TextInput label="Port" hint="1024 through 65535" error="Port 22 is reserved" />);

    const input = screen.getByLabelText('Port');
    const hint = screen.getByText('1024 through 65535');
    const error = screen.getByRole('alert');

    expect(input.getAttribute('aria-describedby')).toBe(`${hint.id} ${error.id}`);
  });
});
