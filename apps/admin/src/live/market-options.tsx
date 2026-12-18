import { Checkbox } from 'tilework-ui';
import { useResource } from './api';

export type MarketState = 'draft' | 'open' | 'paused';
export type MarketOption = {
  id: string;
  territory: string;
  name: string;
  state: MarketState;
  locale: string;
  currency: string;
};

export const marketStates: Record<MarketState, string> = { draft: 'Draft', open: 'Open', paused: 'Paused' };
const ukOptions: MarketOption[] = [
  { id: 'GB', territory: 'GB', name: 'Great Britain', state: 'draft', locale: 'en-GB', currency: 'GBP' },
  { id: 'NI', territory: 'NI', name: 'Northern Ireland', state: 'draft', locale: 'en-GB', currency: 'GBP' },
];

export function MarketCheckboxes({ name, selected, preview = false, preserveLocales = false }: {
  name: string;
  selected: readonly string[];
  preview?: boolean;
  preserveLocales?: boolean;
}) {
  const resource = useResource<{ markets: MarketOption[] }>(preview ? '' : '/admin/markets/options', true);
  const options = resource.data?.markets ?? ukOptions;
  const known = new Set(options.map(market => market.territory));
  return <>
    {options.map(market => <label key={market.territory} className="check-field">
      <Checkbox name={name} value={market.territory} defaultChecked={selected.includes(market.territory)} />
      <span>{market.name}
        {resource.data && market.state !== 'open' && <small className="market-choice-state"> · {marketStates[market.state]}</small>}
      </span>
      {preserveLocales && <input type="hidden" name={name + '-locale-' + market.territory} value={market.locale} />}
    </label>)}
    {selected.filter(territory => !known.has(territory)).map(territory =>
      <label key={territory} className="check-field">
        <Checkbox name={name} value={territory} defaultChecked />
        <span>{territory} <small className="market-choice-state">· Saved destination</small></span>
      </label>)}
    {!preview && !resource.data && <p className="author-help" role="status">
      {resource.error ? 'The market list could not load. Saved destinations are shown.' : 'Loading configured markets…'}
    </p>}
  </>;
}
