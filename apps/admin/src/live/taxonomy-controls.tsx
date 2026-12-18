import { useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus } from 'lucide-react';
import { Button, Select } from 'tilework-ui';
import { catalogueDepartments, defaultTaxonomyIcons, taxonomyIcons, taxonomyLevels, type TaxonomyIconName, type TaxonomyNode } from '@silver-medical/contracts/taxonomy';
import { TaxonomyIcon } from '@silver-medical/ui/taxonomy-icon';
import { formText, save, useResource } from './api';
import { Editor, Field, TaskForm } from './kit';
import './taxonomy.css';

const taxonomyEndpoint = '/admin/catalogue/taxonomy';

export function useTaxonomy(enabled = true) {
  const resource = useResource<{ items: TaxonomyNode[] }>(enabled ? taxonomyEndpoint : '');
  const [saved, setSaved] = useState<TaxonomyNode[]>([]);
  const nodes = useMemo(() => {
    const records = new Map(resource.data?.items.map(node => [node.id, node]));
    for (const node of saved) {
      if ((records.get(node.id)?.version ?? 0) < node.version) records.set(node.id, node);
    }
    return [...records.values()].sort((a, b) => {
      if (a.depth === 0 && b.depth === 0)
        return catalogueDepartments.findIndex(root => root.id === a.id) - catalogueDepartments.findIndex(root => root.id === b.id);
      return a.depth - b.depth || a.name.localeCompare(b.name, 'en-GB');
    });
  }, [resource.data, saved]);
  return {
    ...resource, nodes,
    remember: (node: TaxonomyNode) => setSaved(items => [...items.filter(item => item.id !== node.id), node]),
  };
}

export function taxonomyPath(nodes: TaxonomyNode[], selectedId: string) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const path: TaxonomyNode[] = [];
  for (let node = byId.get(selectedId); node; node = node.parentId ? byId.get(node.parentId) : undefined) {
    path.unshift(node);
  }
  return path;
}

export type TaxonomyEdit = { parent?: TaxonomyNode; node?: TaxonomyNode };

export function TaxonomyDialog({ edit, onSaved, onClose }: {
  edit: TaxonomyEdit; onSaved: (node: TaxonomyNode) => void; onClose: () => void;
}) {
  const { node, parent } = edit;
  const depth = node?.depth ?? (parent ? parent.depth + 1 : 0);
  const level = taxonomyLevels[depth];
  const [icon, setIcon] = useState<TaxonomyIconName>(node?.icon ?? defaultTaxonomyIcons[depth]);

  return createPortal(
    <div onSubmit={event => event.stopPropagation()}>
      <Editor title={node ? 'Edit ' + level.toLowerCase() : 'New ' + level.toLowerCase()}
        description={parent?.name} close={onClose}>
        <TaskForm submit={node ? 'Save changes' : 'Create ' + level.toLowerCase()} action={async form => {
          const values = { name: formText(form, 'classification-name'), icon };
          const result = node
            ? await save<TaxonomyNode>(taxonomyEndpoint + '/' + node.id, { ...values, version: node.version }, 'PATCH')
            : await save<TaxonomyNode>(taxonomyEndpoint, { ...values, parentId: parent?.id ?? null });
          onSaved(result);
        }}>
          <Field label={level + ' name'} name="classification-name" maxLength={80} defaultValue={node?.name}
            readOnly={depth === 0} required />
          <fieldset className="taxonomy-icon-picker">
            <legend>Icon</legend>
            <div className="taxonomy-icon-options">
              {(Object.entries(taxonomyIcons) as [TaxonomyIconName, string][]).map(([value, label]) =>
                <label className="taxonomy-icon-option" key={value} title={label}>
                  <input type="radio" name="classification-icon" aria-label={label} checked={icon === value}
                    onChange={() => setIcon(value)} />
                  <span className="tilework-button">
                    <TaxonomyIcon name={value} />
                    {icon === value && <Check className="taxonomy-icon-check" size={11} aria-hidden="true" />}
                  </span>
                </label>
              )}
            </div>
            <span className="taxonomy-picked-icon">{taxonomyIcons[icon]}</span>
          </fieldset>
        </TaskForm>
      </Editor>
    </div>,
    document.querySelector('.staff-app') ?? document.body,
  );
}

export function TaxonomyPicker({ nodes, value, onChange, onCreate, intent, disabled = false }: {
  nodes: TaxonomyNode[];
  value: string;
  onChange: (value: string) => void;
  onCreate?: (edit: TaxonomyEdit) => void;
  intent: 'filter' | 'product';
  disabled?: boolean;
}) {
  const id = useId();
  const path = taxonomyPath(nodes, value);
  return <div className="taxonomy-picker" data-intent={intent}>
    {taxonomyLevels.map((level, depth) => {
      const parent = path[depth - 1];
      const allow = depth === 0 || Boolean(parent);
      const choices = allow ? nodes.filter(node => node.parentId === (parent?.id ?? null)) : [];
      const current = path[depth];
      const field = id + '-' + depth;
      const emptyLabel = intent === 'filter' ? 'All ' + (depth === 1 ? 'categories' : depth === 2 ? 'subcategories' : level.toLowerCase() + 's')
        : depth === 0 ? 'Choose a department' : 'Choose ' + level.toLowerCase();
      return <div className="taxonomy-select-field" key={level}>
        <label htmlFor={field}>{level}</label>
        <div className="taxonomy-select-control">
          <span className="taxonomy-select-icon"><TaxonomyIcon name={current?.icon ?? defaultTaxonomyIcons[depth]} size={17} /></span>
          <Select id={field} value={current?.id ?? ''} name={intent === 'product' && depth === 0 ? 'department' : undefined}
            required={intent === 'product' && depth === 0} disabled={disabled || !allow}
            onChange={event => onChange(event.target.value || parent?.id || '')}>
            <option value="">{emptyLabel}</option>
            {choices.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </Select>
          {onCreate && depth > 0 && <Button type="button" variant="default" title={'New ' + level.toLowerCase()}
            aria-label={'New ' + level.toLowerCase()} disabled={disabled || !allow} onClick={() => onCreate({ parent })}>
            <Plus size={17} aria-hidden="true" />
          </Button>}
        </div>
      </div>;
    })}
  </div>;
}
