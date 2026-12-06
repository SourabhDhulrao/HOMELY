import { Category, Product, Article } from './types';

export const INITIAL_CATEGORIES: Category[] = [
  {
    id: 'cat-1',
    name: 'Home Decor',
    slug: 'home-decor',
    description: 'Earthy ceramics, warm lighting, and textured textiles that create quiet luxury and everyday serenity.',
    image_url: 'https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-2',
    name: 'Kitchen Essentials',
    slug: 'kitchen-essentials',
    description: 'Functional culinary tools, aesthetic glassware, and wooden accents crafted for joyful meal prep.',
    image_url: 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-3',
    name: 'Home Organization',
    slug: 'home-organization',
    description: 'Clutter-calming modular bins, drawer inserts, and pantry jars designed to bring peace to daily routines.',
    image_url: 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-4',
    name: 'Small Space Solutions',
    slug: 'small-space-solutions',
    description: 'Ingenious multi-use furniture and vertical organizers tailored for compact Indian urban apartments.',
    image_url: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-5',
    name: 'Wall Decor',
    slug: 'wall-decor',
    description: 'Textured canvas hangings, minimalist mirrors, and arch shelving that elevate plain walls.',
    image_url: 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-6',
    name: 'Lamps & Lighting',
    slug: 'lamps-lighting',
    description: 'Warm ambient table lamps, pleated paper shades, and brass sconces that transform room moods.',
    image_url: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-7',
    name: 'Wardrobe Organization',
    slug: 'wardrobe-organization',
    description: 'Velvet non-slip hangers, saree storage covers, and honeycomb drawer dividers.',
    image_url: 'https://images.unsplash.com/photo-1558997519-83ea9252def8?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
  {
    id: 'cat-8',
    name: 'Desk & Study',
    slug: 'desk-organization',
    description: 'Felt desk pads, cable management trays, and wooden pen stands for focused work from home.',
    image_url: 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?q=80&w=1200&auto=format&fit=crop',
    is_active: true,
  },
];

export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'prod-1',
    name: 'Vanselia Handcrafted Ceramic Table Flower Vase Set',
    slug: 'vanselia-ceramic-flower-vase-set',
    description: 'Nordic minimalist stoneware ceramic vase set with anti-slip base and matte off-white textured eggshell finish. Complements dry pampas grass, eucalyptus, or standalone bookshelf vignettes.',
    category_id: 'cat-1',
    category_name: 'Home Decor',
    category_slug: 'home-decor',
    asin: 'B0FDWMDW1K',
    amazon_affiliate_url: 'https://www.amazon.in/dp/B0FDWMDW1K?tag=homelyindia-21',
    image_url: 'https://images.unsplash.com/photo-1612196808214-b8e1d6145a8c?q=80&w=1000&auto=format&fit=crop',
    image_alt: 'Minimalist off-white ceramic table vase set with dried botanicals',
    editorial_note: 'The matte unglazed finish gives this vase a tactile, earthy richness that functions as an art sculpture even when unadorned.',
    best_for: 'Console tables, dry botanical arrangements, and minimalist bookshelf styling.',
    featured: true,
    is_published: true,
    source_type: 'manual',
    price_amount: 699,
    currency: 'INR',
    price_last_updated: '2025-05-10T10:00:00Z',
    created_at: '2025-05-01T08:00:00Z',
    updated_at: '2025-05-10T10:00:00Z',
    editorial_label: "Editor's Pick",
    specs: {
      Material: 'High-fire Stoneware Ceramic',
      Set: 'Set of multi-height vases with non-slip pads',
      Finish: 'Matte Textured Eggshell',
    },
  },
];

export const INITIAL_ARTICLES: Article[] = [
  {
    id: 'art-1',
    title: 'Small Kitchen Organization Ideas for Compact Indian Apartments',
    slug: 'small-kitchen-organization-ideas',
    excerpt: 'How thoughtful vertical storage, turntable carousels, and decanted pantry glass can transform even the tightest galley kitchen into an oasis of culinary calm.',
    cover_image: 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?q=80&w=1200&auto=format&fit=crop',
    author: 'Aanya Sharma',
    published: true,
    published_at: '2025-05-10T12:00:00Z',
    created_at: '2025-05-10T12:00:00Z',
    updated_at: '2025-05-10T12:00:00Z',
    read_time: '5 min read',
    tags: ['Kitchen', 'Organization', 'Small Space'],
    featured_product_ids: [],
    content: `
## Why small kitchens feel cluttered (and how to fix them)

In most Indian urban apartments, kitchen footprints are precious. Between pressure cookers, spice boxes, blenders, and daily groceries, counter surfaces get overwhelmed quickly.

The secret to a calm kitchen is not buying more cabinets—it is creating **deliberate zones** and taking advantage of **vertical height**.

### 1. Clear the Counters: Decant Your Daily Essentials

When you keep commercially branded oil pouches, plastic spice sachets, and vinegar bottles on the counter, visual noise multiplies. Replacing chaotic packaging with an apothecary **borosilicate glass oil dispenser with weighted pour spouts** protects cooking oils from light while giving your countertop an intentional, bistro-like charm.

### 2. Transparent Glass for Moisture & Purity

India's humid monsoons can quickly spoil lentils, whole spices, and tea leaves in unsealed bags. Using **genuine Borosil classic borosilicate glass storage jars** preserves freshness, resists yellow turmeric stains, and lets you see inventory levels at a single glance.

### 3. High-Quality Cookware That Elevates Stovetop Aesthetics

Cooking with multi-layer granite cookware prevents food from sticking while bringing uniform, sophisticated charcoal textures to your kitchen island.

> *"A peaceful kitchen does not require grand square footage—only thoughtful systems that respect your daily cooking rituals."*

Discover our curated kitchen organization collection below to start simplifying your routine today.
    `,
  },
  {
    id: 'art-2',
    title: 'Affordable Decor That Makes Any Room Feel Understated and Luxurious',
    slug: 'affordable-decor-that-feels-luxurious',
    excerpt: 'You do not need high-ticket designer furniture to create everyday warmth. Discover the tactile textures, muted ceramics, and ambient lighting tricks that redefine simple spaces.',
    cover_image: 'https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?q=80&w=1200&auto=format&fit=crop',
    author: 'Rohan Mehra',
    published: true,
    published_at: '2025-05-12T14:00:00Z',
    created_at: '2025-05-12T14:00:00Z',
    updated_at: '2025-05-12T14:00:00Z',
    read_time: '4 min read',
    tags: ['Home Decor', 'Living Room', 'Affordable Luxury'],
    featured_product_ids: ['prod-1'],
    content: `
## The Philosophy of Quiet Luxury at Home

True luxury at home is never loud. It is not about gilded chrome or loud logos; it is about tactile textures, warm shadows, natural materials, and breathing room.

Here are four simple, budget-conscious additions that subtly elevate your living spaces:

### 1. Sculptural Ceramics with Organic Silhouettes

Instead of filling every shelf with trinkets, pick one or two focal items with interesting silhouettes. A **handcrafted Vanselia ceramic vase set in matte eggshell** functions as an art sculpture even when unadorned. Pair it with dried twigs or bunny tails for understated elegance.

### 2. Move Away from Overhead Harsh White Tubelights

The single quickest way to ruin the atmosphere of an Indian living room is harsh cool-white 6500K overhead lighting. Switch off the ceiling glare after sunset and turn on **warm 2700K golden standing floor lamps**. The diffused, gentle glow softens the room's corners and prepares the mind for restorative sleep.

### 3. Layering Earthy Natural Textures

Blend woven cotton table runners over natural wooden tables. The natural fiber brings the honest tactile charm of craft into modern spaces, grounding furniture with effortless poise.
    `,
  },
  {
    id: 'art-3',
    title: 'Smart Rental-Friendly Storage Ideas for Indian Homes',
    slug: 'smart-rental-friendly-storage-ideas',
    excerpt: 'Living in a rented flat where drilling into tiles is forbidden? Here are heavy-duty, beautiful no-drill organizing essentials that travel with you to your next home.',
    cover_image: 'https://images.unsplash.com/photo-1584622781564-1d987f7333c1?q=80&w=1200&auto=format&fit=crop',
    author: 'Priya Nambiar',
    published: true,
    published_at: '2025-05-15T11:00:00Z',
    created_at: '2025-05-15T11:00:00Z',
    updated_at: '2025-05-15T11:00:00Z',
    read_time: '6 min read',
    tags: ['Renting', 'Storage', 'Small Space'],
    featured_product_ids: [],
    content: `
## Organizing Without Damaging Landlord Security Deposits

One of the greatest challenges of urban rental living is landlord restrictions against wall drilling. Luckily, modern damage-free adhesives and under-furniture modular solutions now allow tenants to create stunning, bespoke organization systems without leaving a mark.

### 1. 3M Command Damage-Free Hanging

Cheap stick-on hooks frequently pull paint away upon removal. In contrast, genuine **3M Command Designer hooks** offer reliable hold for towels, keys, and accessories, holding securely on bathroom tiles and painted walls while removing cleanly with zero residue.

### 2. Exploiting the Gap Beneath Your Bed

Almost every apartment has wasted space under beds. An **extra-large underbed storage organizer with a dustproof zipper** slides straight into this unused sliver, keeping winter duvets and seasonal ethnic wear clean and hidden.

### 3. Solid Sheesham Compact Furniture

Instead of buying bulky veneer furniture, opt for compact solid wood accent tables that serve as nightstands, tea tables, or plant stands and easily relocate to your next flat.
    `,
  },
  {
    id: 'art-4',
    title: 'How to Curate a Calm, Minimal Bedroom Sanctuary',
    slug: 'how-to-curate-a-calm-minimal-bedroom',
    excerpt: 'Clear surfaces, tactile bedding, and intentional nightstand styling to help you unwind and sleep better.',
    cover_image: 'https://images.unsplash.com/photo-1595428774223-ef52624120d2?q=80&w=1200&auto=format&fit=crop',
    author: 'Aanya Sharma',
    published: true,
    published_at: '2025-05-18T10:00:00Z',
    created_at: '2025-05-18T10:00:00Z',
    updated_at: '2025-05-18T10:00:00Z',
    read_time: '4 min read',
    tags: ['Bedroom', 'Minimalism', 'Wellness'],
    featured_product_ids: [],
    content: `
## Reclaiming Rest in a Fast-Paced World

Your bedroom should be the quietest room in your home—a sanctuary where sensory overload from bustling city traffic and work screens falls away.

### 1. Edit the Nightstand Surface

The only items that belong on your nightstand are a calming light source, a book, and a glass of water. Store chargers, medicines, and loose items inside fabric closet bins or drawer boxes.

### 2. Wardrobe Drawer Harmony

When your wardrobe drawers are a tangled mess of socks and undergarments, getting dressed in the morning introduces micro-stress. Using **modular fabric drawer organizers** keeps every item rolled and visible, turning opening a drawer into a soothing ritual.

### 3. Soften Cold Marble Floors

A textured runner beside your bed gives your feet a soft, comforting landing every morning.
    `,
  },
];
