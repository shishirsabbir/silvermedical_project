import { LinkButton } from '@silver-medical/ui/controls';
import type { CatalogueProduct } from '../catalogue/catalogue';
import { homepageBanner } from '../assets/banners';
import { Collections, Help, Hero, Journal, PracticeStory } from './editorial';
import { Essentials } from './essentials';

export function SilverEditStorefront({items}: {items?: CatalogueProduct[]}) {
  return <main id="main" className="edit-home">
    <link rel="preload" as="image" fetchPriority="high" media="(max-width: 48rem)" href={homepageBanner.mobile.src}/>
    <link rel="preload" as="image" fetchPriority="high" media="(width > 48rem)" href={homepageBanner.desktop.src}/>
    <Hero/><Collections/>
    <Essentials items={items}/>
    <PracticeStory/><Journal/><Help/>
    <section className="edit-cta"><div className="edit-shell"><h2>Find the essentials.<br/><em>Focus on the care.</em></h2><LinkButton href="/shop">Explore the catalogue</LinkButton></div></section>
  </main>;
}
