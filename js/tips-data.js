// ---------------------------------------------------------
// The tips on the homepage. General advice that stays true, not news.
//
// id:       unique, never reused
// category: a key from tipCategories
// title, text: keep the text to one or two sentences
// link:     optional { label, href } to a page on this site
// ---------------------------------------------------------
window.LAZYBOX.tipCategories = {
  development: "Website development",
  security: "Website security",
  seo: "SEO",
  speed: "Speed and performance",
  wordpress: "WordPress",
  ecommerce: "Shopify and e-commerce",
  builders: "Wix and Webflow",
  business: "Business websites",
  ux: "User experience",
  maintenance: "Maintenance",
  marketing: "Digital marketing",
  mistakes: "Common mistakes",
  conversion: "Conversion",
  online: "Online business",
  technology: "Technology and platforms",
};

window.LAZYBOX.tips = [
  // Website development
  { id: 1, category: "development", title: "Write the goal before the brief", text: "Decide the one thing visitors should do on your site, such as book, buy or call. Every page is easier to design once that is clear.", link: { label: "Tell us your goal", href: "contact.html" } },
  { id: 2, category: "development", title: "Gather your content early", text: "Missing text and photos hold up more websites than code does. Start collecting them while the design is still being drawn." },
  { id: 3, category: "development", title: "Design for phones first", text: "A layout that works on a small screen is easy to expand. The other way round usually means cutting things people needed." },
  { id: 4, category: "development", title: "Agree the scope in writing", text: "A short list of pages, features and what is not included protects both sides and keeps the budget steady.", link: { label: "See how projects run", href: "about.html#process" } },

  // Website security
  { id: 5, category: "security", title: "Use HTTPS on every page", text: "It encrypts what visitors send and avoids the browser's \"Not secure\" label. Many hosts include the certificate free of charge." },
  { id: 6, category: "security", title: "Turn on two-step sign-in", text: "A stolen password alone then isn't enough to get into your website, domain or email account." },
  { id: 7, category: "security", title: "Give everyone their own login", text: "Shared accounts make it hard to see who changed what, or to remove one person's access when they leave." },
  { id: 8, category: "security", title: "A backup counts once it has been restored", text: "Keep copies away from your web host and test bringing one back before you ever need it.", link: { label: "See maintenance", href: "pricing.html#panel-pr-extra" } },

  // SEO
  { id: 9, category: "seo", title: "Give each page one clear topic", text: "A page about one service is easier to find in search than a single page that lists everything you do." },
  { id: 10, category: "seo", title: "Write page titles for people", text: "The title is often the first thing someone reads in search results. Say what the page offers, in plain words." },
  { id: 11, category: "seo", title: "Describe your images", text: "Alt text helps people who use screen readers, and gives search engines context about the picture." },
  { id: 12, category: "seo", title: "Redirect old addresses", text: "When a page moves, a 301 redirect sends visitors and search engines to the new one instead of an error.", link: { label: "Planning a redesign?", href: "services.html#improve" } },

  // Speed and performance
  { id: 13, category: "speed", title: "Resize photos before uploading", text: "A photo straight from a phone can be several megabytes. Saving it at the size it is shown often makes the biggest difference to loading time." },
  { id: 14, category: "speed", title: "Every extra script has a cost", text: "Chat boxes, trackers and pop-ups all have to load. Remove the ones nobody on your team looks at." },
  { id: 15, category: "speed", title: "Test on a real phone", text: "A fast office connection hides problems. Try your site on mobile data to see what many visitors see." },
  { id: 16, category: "speed", title: "Reserve space for images", text: "Setting width and height stops the page from jumping while pictures load, so people don't tap the wrong thing." },

  // WordPress
  { id: 17, category: "wordpress", title: "Fewer plugins, better chosen", text: "Each plugin is code someone has to keep safe. Pick ones that are updated regularly and delete those you don't use.", link: { label: "WordPress services", href: "platforms.html#cms" } },
  { id: 18, category: "wordpress", title: "Use a child theme for custom code", text: "Changes made directly in a theme can be lost at the next update. A child theme keeps them separate." },
  { id: 19, category: "wordpress", title: "Try updates on a staging copy", text: "Test big updates on a private copy first, so a conflict shows up there and not in front of customers." },

  // Shopify and e-commerce
  { id: 20, category: "ecommerce", title: "Show delivery costs early", text: "An unexpected cost at checkout is a common reason to leave. Put shipping prices on the product page or in the cart." },
  { id: 21, category: "ecommerce", title: "Answer questions on the product page", text: "Size, material, delivery time and returns: if a shopper has to email to find out, many won't." },
  { id: 22, category: "ecommerce", title: "Place a test order yourself", text: "Buy something from your own store on a phone, then refund it. You'll see the emails, the wording and any rough edges.", link: { label: "Online store services", href: "services.html#stores" } },
  { id: 23, category: "ecommerce", title: "Audit your store's apps", text: "Unused Shopify apps can add monthly fees and slow pages down. Review the list a few times a year." },

  // Wix and Webflow
  { id: 24, category: "builders", title: "Check the mobile view in Wix", text: "Wix has a separate mobile editor. After changing the desktop page, open the mobile view and check it too." },
  { id: 25, category: "builders", title: "Let the Webflow CMS repeat itself", text: "For team members, projects or articles, build one template and a collection. New entries then need no design work." },
  { id: 26, category: "builders", title: "Choose the builder your team can edit", text: "The best platform is often the one the person updating the site feels comfortable using every week.", link: { label: "Compare platforms", href: "platforms.html" } },

  // Business websites
  { id: 27, category: "business", title: "Say what you do in one sentence", text: "A new visitor should understand your business from the first line of the homepage, without scrolling." },
  { id: 28, category: "business", title: "Make contact details easy to find", text: "Put your phone, email or booking link in the header or footer of every page, not only on the contact page." },
  { id: 29, category: "business", title: "Use photos of the real thing", text: "Genuine pictures of your team, shop or work build more trust than polished stock photos." },
  { id: 30, category: "business", title: "Own your domain name", text: "Register it in your business's own account, not a supplier's, so you can always move your site." },

  // User experience
  { id: 31, category: "ux", title: "Write buttons that say what happens", text: "\"Get a quote\" tells people more than \"Submit\" or \"Click here\", and works better for screen readers too." },
  { id: 32, category: "ux", title: "Check your colour contrast", text: "Pale grey text can look elegant and be hard to read in sunlight. Aim for a contrast ratio of at least 4.5 to 1." },
  { id: 33, category: "ux", title: "Try your site without a mouse", text: "Press Tab through a page. If you can't see where you are or reach a button, some visitors can't either." },
  { id: 34, category: "ux", title: "Keep the menu short", text: "Name pages with the words your customers use, and group the rest. A long menu makes every choice slower." },

  // Maintenance
  { id: 35, category: "maintenance", title: "Send yourself a message each month", text: "Contact forms can stop working without any warning. A regular test costs a minute and can save lost enquiries." },
  { id: 36, category: "maintenance", title: "Put renewal dates in a calendar", text: "Expired domains and certificates take websites offline. Turn on automatic renewal and keep the card details current." },
  { id: 37, category: "maintenance", title: "Look for broken links", text: "Pages move and other sites close. A quick check every few months keeps visitors from hitting dead ends.", link: { label: "Website maintenance", href: "services.html#improve" } },

  // Digital marketing
  { id: 38, category: "marketing", title: "Send each advert to its own page", text: "A landing page that repeats the advert's promise usually works better than sending people to the homepage." },
  { id: 39, category: "marketing", title: "Build an email list you own", text: "Social platforms can change what followers see. An email list, collected with permission, stays yours." },
  { id: 40, category: "marketing", title: "Measure one or two things that matter", text: "Enquiries and sales tell you more than page views. Set up tracking for those first." },

  // Common mistakes
  { id: 41, category: "mistakes", title: "Launching and forgetting", text: "Old prices, past events and last year's opening hours make a business look closed. Set a date to review your pages." },
  { id: 42, category: "mistakes", title: "Asking for too much in a form", text: "Every extra field gives someone a reason to stop. Ask only for what you need to reply." },
  { id: 43, category: "mistakes", title: "Hiding text inside pictures", text: "Words in an image can't be translated, resized or read aloud. Use real text and style it." },

  // Conversion
  { id: 44, category: "conversion", title: "One main action per page", text: "When three buttons compete, people hesitate. Make one obvious and let the others be quieter links." },
  { id: 45, category: "conversion", title: "Tell people what happens next", text: "\"We reply with questions and a written quote\" makes sending a form feel safer than a button alone.", link: { label: "Start a project", href: "contact.html" } },

  // Online business
  { id: 46, category: "online", title: "Start with the smallest useful version", text: "Launch the pages or products that matter most, learn from real visitors, then add the rest." },
  { id: 47, category: "online", title: "Plan for running costs", text: "Besides the build, allow for the domain, hosting, apps, payment fees and upkeep. They continue after launch.", link: { label: "What prices include", href: "faq/index.html#pricing" } },
  { id: 48, category: "online", title: "Publish your policies", text: "Clear privacy, delivery and returns pages answer common worries, and are required by law in many places." },

  // Technology and platforms
  { id: 49, category: "technology", title: "An API lets your tools talk", text: "It can send new orders to your accounts, or enquiries to your customer list, without copying by hand.", link: { label: "Integration services", href: "services.html#more" } },
  { id: 50, category: "technology", title: "Hosted or self-hosted?", text: "Hosted platforms such as Shopify or Wix look after servers and updates for you. Self-hosted WordPress gives more control and more upkeep." },
];
