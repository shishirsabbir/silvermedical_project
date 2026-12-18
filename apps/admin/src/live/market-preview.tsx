import { useState } from 'react';
import { Button, InfoBar } from 'tilework-ui';
import { formText, useResource } from './api';
import { Field, LoadState, Panel, SelectField } from './kit';
import { currencyAmount, type Currency } from './market-pricing';

type PreviewResult = {
  product: null | { sku: string; name: string; status: string; approvedForMarket: boolean; pricePence: number | null };
  quantity: number;
  buyer: string;
  provider: string;
  service: string;
  eligibleServices: string[];
  issues: string[];
  canCheckout: boolean;
  subtotalPence: number | null;
  shippingPence: number | null;
  taxPence: number | null;
  totalPence: number | null;
};
export const paymentLabels: Record<string, string> = { local: 'Development payment', paypal: 'PayPal', revolut: 'Revolut' };
const serviceLabels: Record<string, string> = { standard: 'Standard', express: 'Express' };

export function MarketPreview({ path, market, availablePaymentMethods }: {
  path: string; market: Currency & { name: string; paymentMethods: string[] }; availablePaymentMethods: string[];
}) {
  const [query, setQuery] = useState('');
  const source = useResource<{ preview: PreviewResult }>(query ? path + '/preview?' + query : '');
  const preview = source.data?.preview;
  const methods = [...new Set([...market.paymentMethods, ...availablePaymentMethods])];
  return <div className="live-stack">
    <Panel title={'Preview ' + market.name}>
      <p className="settings-intro">Check the configured rules for a SKU and buyer. Previewing creates no order.</p>
      <form className="market-form-layout" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const values = { sku: formText(form, 'sku'), quantity: formText(form, 'quantity'),
          buyer: formText(form, 'buyer'), service: formText(form, 'service'), provider: formText(form, 'provider') };
        const nextQuery = new URLSearchParams(values).toString();
        if (nextQuery === query) source.reload();
        else setQuery(nextQuery);
      }}>
        <Field label="Product SKU" name="sku" required maxLength={80} />
        <Field label="Quantity" name="quantity" type="number" required min="1" step="1" defaultValue="1" />
        <SelectField label="Buyer" name="buyer"><option value="public">Consumer</option><option value="professional">Verified professional</option></SelectField>
        <SelectField label="Delivery service" name="service" required={false}>
          <option value="">Select automatically</option>
          {Object.entries(serviceLabels).map(([service,label])=><option key={service} value={service}>{label}</option>)}
        </SelectField>
        <SelectField label="Payment method" name="provider" required={false} defaultValue={market.paymentMethods[0] || ''}>
          <option value="">Select automatically</option>
          {methods.map(method => <option key={method} value={method}>{paymentLabels[method] ?? method}</option>)}
        </SelectField>
        <Button type="submit" variant="primary">Preview checkout</Button>
      </form>
    </Panel>
    {query && !preview && <LoadState error={source.error} retry={source.reload} />}
    {preview && <Panel title="Preview result">
      <InfoBar severity={preview.canCheckout ? 'success' : 'warning'}>
        {preview.canCheckout ? 'The configured rules allow this purchase.' : 'This purchase would be blocked.'}
      </InfoBar>
      {preview.product && <dl className="market-total-list">
        <div><dt>Product</dt><dd>{preview.product.name} · {preview.product.sku}</dd></div>
        <div><dt>Approved for market</dt><dd>{preview.product.approvedForMarket ? 'Yes' : 'No'}</dd></div>
        <div><dt>Unit price</dt><dd>{currencyAmount(preview.product.pricePence, market)}</dd></div>
        <div><dt>Quantity</dt><dd>{preview.quantity}</dd></div>
        <div><dt>Available delivery services</dt><dd>{preview.eligibleServices.map(service=>serviceLabels[service] ?? service).join(', ') || 'None'}</dd></div>
      </dl>}
      {preview.issues.length > 0 && <ul className="market-preview-issues">{preview.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
      {preview.totalPence !== null && <dl className="market-total-list">
        <div><dt>Products</dt><dd>{currencyAmount(preview.subtotalPence, market)}</dd></div>
        <div><dt>Delivery</dt><dd>{currencyAmount(preview.shippingPence, market)}</dd></div>
        <div><dt>Tax</dt><dd>{currencyAmount(preview.taxPence, market)}</dd></div>
        <div><dt>Total</dt><dd>{currencyAmount(preview.totalPence, market)}</dd></div>
      </dl>}
    </Panel>}
  </div>;
}
