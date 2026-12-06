import { describe, expect, it } from 'vitest';
import { normalizePublicUrl } from '@/lib/config/env';

describe('Public Config Env Normalization', () => {
  it('trims pasted whitespace and trailing slashes from public URLs', () => {
    expect(
      normalizePublicUrl(
        '  https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1/  ',
        'http://localhost:3001/api/v1'
      )
    ).toBe('https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1');

    expect(normalizePublicUrl('   ', 'http://localhost:3001/api/v1')).toBe(
      'http://localhost:3001/api/v1'
    );
    expect(normalizePublicUrl(undefined, '')).toBe('');
  });
});
