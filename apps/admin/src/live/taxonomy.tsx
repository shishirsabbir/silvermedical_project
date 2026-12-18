import { useState } from 'react';
import { ArrowRight, Check, ChevronRight, Pencil, Plus } from 'lucide-react';
import { Button } from 'tilework-ui';
import { defaultTaxonomyIcons, taxonomyLevels, type TaxonomyNode } from '@silver-medical/contracts/taxonomy';
import { TaxonomyIcon } from '@silver-medical/ui/taxonomy-icon';
import { ActionLink, LoadState } from './kit';
import { TaxonomyDialog, taxonomyPath, useTaxonomy, type TaxonomyEdit } from './taxonomy-controls';

export function CatalogueStructure() {
  const resource = useTaxonomy();
  const [selectedId, setSelectedId] = useState('');
  const [edit, setEdit] = useState<TaxonomyEdit | null>(null);
  const [message, setMessage] = useState('');
  const departments = resource.nodes.filter(node => node.depth === 0);
  const path = taxonomyPath(resource.nodes, selectedId || departments[0]?.id || '');
  const selected = path.at(-1);

  if (!resource.data) return <LoadState error={resource.error} retry={resource.reload} />;

  function saved(node: TaxonomyNode) {
    resource.remember(node);
    setSelectedId(node.id);
    setMessage(taxonomyLevels[node.depth] + ' saved.');
    setEdit(null);
  }

  return <div className="taxonomy-workspace">
    <section className="taxonomy-browser" aria-label="Catalogue structure">
      <div className="taxonomy-location">
        <ol aria-label="Selected classification">
          {path.map((node, index) => <li key={node.id}>
            {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
            <TaxonomyIcon name={node.icon} size={16} />
            <span>{node.name}</span>
          </li>)}
        </ol>
        {selected && <div className="button-row">
          <Button variant="default" onClick={() => setEdit({ node: selected, parent: path.at(-2) })}>
            <Pencil size={16} aria-hidden="true" /> Edit {taxonomyLevels[selected.depth].toLowerCase()}
          </Button>
          <ActionLink href={'#catalogue/classification/' + encodeURIComponent(selected.id)}>
            View products <ArrowRight size={16} aria-hidden="true" />
          </ActionLink>
        </div>}
      </div>
      <div className="taxonomy-columns">
        {taxonomyLevels.map((level, depth) => {
          const parent = path[depth - 1];
          const options = depth === 0 ? departments : resource.nodes.filter(node => node.parentId === parent?.id);
          const enabled = Boolean(parent);
          return <section className="taxonomy-column" aria-labelledby={'taxonomy-column-' + depth} key={level}>
            <header>
              <TaxonomyIcon name={defaultTaxonomyIcons[depth]} />
              <h2 id={'taxonomy-column-' + depth}>{level}</h2>
              {depth > 0 && <Button variant="subtle" className="taxonomy-add" aria-label={'New ' + level.toLowerCase()}
                title={'New ' + level.toLowerCase()} disabled={!enabled} onClick={() => setEdit({ parent })}>
                <Plus size={18} aria-hidden="true" />
              </Button>}
            </header>
            {options.length > 0 ? <ul className="taxonomy-options">
              {options.map(node => <li key={node.id}>
                <button type="button" className="taxonomy-option" aria-pressed={path[depth]?.id === node.id}
                  onClick={() => { setSelectedId(node.id); setMessage(''); }}>
                  <span className="taxonomy-option-icon"><TaxonomyIcon name={node.icon} size={19} /></span>
                  <span>{node.name}</span>
                  {depth < 3 ? <ChevronRight size={16} aria-hidden="true" /> :
                    path[depth]?.id === node.id && <Check size={16} aria-hidden="true" />}
                </button>
              </li>)}
            </ul> : <div className="taxonomy-empty">
              {enabled ? <Button variant="default" onClick={() => setEdit({ parent })}>
                <Plus size={16} aria-hidden="true" /> Add {level.toLowerCase()}
              </Button> : depth > 0 && <p>Select a {taxonomyLevels[depth - 1].toLowerCase()} to continue.</p>}
            </div>}
          </section>;
        })}
      </div>
    </section>
    <p className="taxonomy-feedback" role="status">{message}</p>
    {edit && <TaxonomyDialog edit={edit} onClose={() => setEdit(null)} onSaved={saved} />}
  </div>;
}
