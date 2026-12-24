import { describe, expect, it } from 'vitest';
import { isNameAllowed } from './moderate-name.js';

describe('isNameAllowed', () => {
  it.each([
    'fuckface',
    'xx_fuck_xx',
    'f_u_c_k',
    'fück',
    'sh1t',
    'shit69',
    'n1gger',
    'the_nazis',
    'The Shits',
    'CUNT',
    '$hit crew',
  ])('refuses %s', (name) => {
    expect(isNameAllowed(name)).toBe(false);
  });

  it.each([
    'thursday_crew',
    'The Regulars',
    'cox_wang',
    'willy',
    'scunthorpe',
    'dickson',
    'ashkenazi',
    'therapist_1',
    'grape_ape',
    'god_damn',
    'Whit Lerner',
    'whit_lerner',
    'bass5',
    'Peacock',
    'Raccoons',
    '303',
    '🎸',
  ])('allows %s', (name) => {
    expect(isNameAllowed(name)).toBe(true);
  });
});
