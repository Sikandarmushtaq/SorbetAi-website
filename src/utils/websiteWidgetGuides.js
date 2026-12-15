export const websiteWidgetGuides = {
  WordPress: [
    "Open your WordPress administration dashboard.",
    "Go to Plugins and install a trusted header and footer code plugin, if your WordPress plan supports plugins.",
    "Open the plugin settings and locate the site-wide Footer or Body End section.",
    "Copy your Bellbee embed code and paste the complete snippet into the footer field.",
    "Save your changes and clear any website or CDN cache.",
    "Visit your published website in a new browser tab and open the chat bubble.",
  ],

  Shopify: [
    "Sign in to your Shopify administration dashboard.",
    "Open Online Store → Themes.",
    "Duplicate your theme before editing its source code.",
    "Open the theme actions menu and select Edit code.",
    "Locate Layout → theme.liquid.",
    "Paste your complete Bellbee embed code immediately before the closing body tag.",
    "Save the theme and make sure the updated theme is published.",
    "Open your storefront and send a test message through the widget.",
  ],

  Wix: [
    "Sign in to your Wix dashboard and select your website.",
    "Make sure your website is published and has a connected domain on a plan that supports custom code.",
    "Open Settings and locate Custom Code.",
    "Choose Add Custom Code and paste your complete Bellbee snippet.",
    "Select All Pages and place the code at Body – end.",
    "Apply the changes and publish your website if required.",
    "Open the live website rather than the editor preview to test the widget.",
  ],

  Squarespace: [
    "Sign in to Squarespace and open your website dashboard.",
    "Locate Code Injection in your website settings.",
    "Make sure your subscription supports site-wide JavaScript code injection.",
    "Paste the complete Bellbee snippet into the Footer field.",
    "Save the changes.",
    "Open the published website and confirm the chat bubble appears.",
  ],

  "HTML / JavaScript": [
    "Open your website source code.",
    "Locate the main HTML document or shared page layout.",
    "Copy the generated Bellbee embed snippet.",
    "Paste it immediately before the closing body tag.",
    "Include the script only once per page.",
    "Deploy the updated website and open its public URL.",
  ],

  React: [
    "Open your React website project.",
    "For Create React App, locate public/index.html. For Vite, locate the root index.html.",
    "Paste the complete generated Bellbee script before the closing body tag.",
    "Do not paste a plain script tag into repeatedly rendered React components.",
    "Build and redeploy your application.",
    "Open the production website and test navigation and the chat bubble.",
  ],

  "Next.js": [
    "Open the root layout for your App Router project, or the custom App component for your Pages Router project.",
    "Import Script from next/script.",
    "Use a single Script component with the loader URL and data-bellbee-widget attribute from your generated snippet.",
    "Set strategy to afterInteractive and preserve the actual public widget key.",
    "Place the component in the shared layout so that it loads once across the website.",
    "Build, deploy and test the published website.",
  ],

  "Custom / Developer": [
    "Copy the complete generated embed snippet.",
    "Add it to your application’s shared HTML template before the closing body tag.",
    "Ensure the loader executes only once on each page.",
    "If your website uses a Content Security Policy, merge the provided CSP origins into your existing policy.",
    "Do not expose dashboard credentials or attempt to generate visitor tokens manually.",
    "Deploy your website and verify the chat widget on the configured domain.",
  ],
};
