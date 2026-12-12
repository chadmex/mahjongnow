import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import { EmailAccount } from './EmailAccount';

it('offers passwordless sign-in and registration to guests', () => {
  const html = renderToStaticMarkup(<EmailAccount email={null} />);
  expect(html).toContain('Sign in / Register');
  expect(html).toContain('type="email"');
  expect(html).toContain('Send code');
  expect(html).not.toContain('type="password"');
});

it('shows the signed-in email inside the account dialog with a sign-out action', () => {
  const html = renderToStaticMarkup(<EmailAccount email="player@example.com" />);
  expect(html.split('<dialog')[0]).not.toContain('player@example.com');
  expect(html).toContain('player@example.com');
  expect(html).toContain('Sign out');
  expect(html).not.toContain('Send code');
});
