import { describe, expect, it } from 'vitest';
import { readTicketPagePrice } from './price.js';

const DATE = '2027-06-02';
const ld = (value: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const event = (offers: unknown, startDate = `${DATE}T20:00:00-06:00`) => ({
  '@type': 'MusicEvent',
  startDate,
  offers,
});
const read = (html: string) => readTicketPagePrice(html, DATE);

describe('readTicketPagePrice, structured data', () => {
  it('reads an offer, its ticket and what the page says about fees', () => {
    expect(
      read(
        `${ld(event({ name: 'General Admission', price: '45.50', priceCurrency: 'USD' }))}<p>Plus fees</p>`,
      ),
    ).toEqual({ min: 45.5, max: null, label: 'GA', fees: 'extra' });
  });

  it('takes the lowest of several tickets, with the highest as its top', () => {
    expect(
      read(
        ld(
          event([
            { name: 'VIP', price: 120 },
            { name: 'Balcony', price: 60 },
          ]),
        ),
      ),
    ).toEqual({ min: 60, max: 120, label: 'Balcony', fees: null });
  });

  it('reads an aggregate offer inside a graph', () => {
    expect(
      read(ld({ '@graph': [event({ lowPrice: '25', highPrice: '40' })] })),
    ).toMatchObject({ min: 25, max: 40, label: null });
  });

  it('reads the show’s own night when the page lists others', () => {
    expect(
      read(
        ld([
          event({ price: 10 }, '2027-06-01'),
          event({ price: 30 }),
          event({ price: 20 }, '2027-06-03'),
        ]),
      ),
    ).toMatchObject({ min: 30 });
  });

  it('reads a UTC start as the Denver night it is', () => {
    expect(
      read(
        ld([
          event({ price: 10 }, '2027-06-02T02:00:00Z'),
          event({ price: 30 }, '2027-06-03T02:00:00Z'),
        ]),
      ),
    ).toMatchObject({ min: 30 });
  });

  it('is not thrown by a letter that lowercases to two', () => {
    expect(read(`<title>İ</title>${ld(event({ price: 30 }))}`)).toMatchObject({
      min: 30,
    });
  });

  it('gives no price from another night, or from several undated ones', () => {
    expect(
      read(`${ld(event({ price: 10 }, '2027-06-01'))}<p>GA ticket $10</p>`),
    ).toBeNull();
    expect(
      read(ld([{ offers: { price: 10 } }, { offers: { price: 20 } }])),
    ).toBeNull();
  });

  it('ignores a zero placeholder, another currency and broken data', () => {
    expect(read(ld(event({ price: '0.00' })))).toBeNull();
    expect(
      read(
        `${ld(event({ price: 20, priceCurrency: 'CAD' }))}<p>Ticket $20</p>`,
      ),
    ).toBeNull();
    expect(
      read('<script type="application/ld+json">{oops</script>'),
    ).toBeNull();
  });
});

describe('readTicketPagePrice, visible words', () => {
  it('reads amounts beside a ticket word', () => {
    expect(
      read(
        '<ul><li><b>General Admission</b> <span>$35.00</span></li><li>VIP ticket $1,250</li></ul><p>All prices include fees</p>',
      ),
    ).toEqual({ min: 35, max: 1250, label: 'GA', fees: 'included' });
  });

  it('leaves out parking, merch, fees and amounts with no ticket word', () => {
    expect(
      read(
        '<p>Parking tickets $20</p><p>Ticket fees: $6</p><p>T-shirt $30</p><script>"ticket $9"</script>',
      ),
    ).toBeNull();
  });

  it('does not call a price GA when a cheaper ticket is not', () => {
    expect(read('<p>GA $40</p><p>Balcony ticket $25</p>')).toMatchObject({
      min: 25,
      max: 40,
      label: null,
    });
  });

  it('reads the ticket, not the fee beside it', () => {
    expect(read('<p>GA ticket $20 + $5 fee</p>')).toMatchObject({
      min: 20,
      max: null,
    });
    for (const words of [
      '<p>Tickets $20, service fee $6</p>',
      '<tr><td>GA ticket $20</td><td>Service fee $6</td></tr>',
      '<p>Tickets $20 <span>Fee $6</span></p>',
    ]) {
      expect(read(words)).toMatchObject({ min: 20, max: null });
    }
  });

  it('does not call a line with two prices GA', () => {
    expect(read('<p>GA $40, Balcony $25</p>')).toMatchObject({
      min: 25,
      max: 40,
      label: null,
    });
  });

  it('says nothing about fees when the page says both', () => {
    expect(
      read('<p>Ticket $20 plus fees</p><p>Fees included at the box office</p>'),
    ).toMatchObject({ min: 20, fees: null });
  });

  it('does not take "fees not included" for included', () => {
    expect(read('<p>Ticket $20, fees not included</p>')?.fees).toBe('extra');
    expect(
      read('<p>Ticket $20</p><p>Prices don’t include fees</p>')?.fees,
    ).toBe('extra');
  });

  it('gives up quickly on hostile markup', () => {
    const started = Date.now();
    read('<script '.repeat(50_000));
    read('<!--'.repeat(50_000));
    read('<'.repeat(200_000));
    read('<p>dos $1'.repeat(200_000));
    read('<p>GA $9 ticket fee'.repeat(100_000));
    read('<script></script>'.repeat(100_000));
    read(`${'ticket $1 '.repeat(200_000)}`);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
