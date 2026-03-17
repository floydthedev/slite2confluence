const { program } = require('commander');
const { version } = require('../package.json');

const { parseSliteUrl } = require('./slite/parse-slite-url');
const { parseConfluenceUrl } = require('./confluence/parse-confluence-url');

exports.parseCommand = function() {
  program
    .storeOptionsAsProperties(false)
    .passCommandToAction(false);

  let sliteUrl = null;
  let confluenceUrl = null;
  program
    .version(version)
    .arguments('<slite-url> <confluence-url>')
    .action((s, c) => { sliteUrl = s; confluenceUrl = c; })
    
  program
    .requiredOption(
      '--slite-token <slite-token>', 
      'Create a Slite API key in Settings > API. You can also set it via environment variable `SLITE_TOKEN` or `SLITE_API_KEY`.', 
      process.env['SLITE_TOKEN'] || process.env['SLITE_API_KEY']
    )
    .requiredOption(
      '--confluence-token <confluence-token>', 
      'Create an Atlassian API token. You can also set it via environment variable `CONFLUENCE_TOKEN` or `CONFLUENCE_API_TOKEN`.', 
      process.env['CONFLUENCE_TOKEN'] || process.env['CONFLUENCE_API_TOKEN']
    )
    .requiredOption(
      '--confluence-email <confluence-email>', 
      'Confluence account email. You can also set it via environment variable `CONFLUENCE_EMAIL`.', 
      process.env['CONFLUENCE_EMAIL'],
    )
    .option(
      '--confluence-cloud-id <confluence-cloud-id>',
      'Optional: required for Atlassian scoped API tokens used through api.atlassian.com. You can also set `CONFLUENCE_CLOUD_ID`.',
      process.env['CONFLUENCE_CLOUD_ID'],
    )

  program
    .option('-d, --dry-run', 'dry-run')
    .option('-r, --recursive', 'Migrate pages recursively')
    .option('--no-convert', 'Skip AST rendering and publish raw markdown in a preformatted block')
    .option('--bypass-duplicate-error', 'Retry confluence page creation with a random string appended to the page title upon title duplicate error')
    .option(
      '--confluence-parent-page-id <confluence-parent-page-id>',
      'Optional parent page id override. You can also set `CONFLUENCE_PARENT_PAGE_ID`.',
      process.env['CONFLUENCE_PARENT_PAGE_ID'],
    );

  const options = program.parse(process.argv).opts();
  const parsedSliteUrl = parseSliteUrl(sliteUrl);
  const parsedConfluenceUrl = parseConfluenceUrl(confluenceUrl);
  const parentPageId = options.confluenceParentPageId || parsedConfluenceUrl.pageId;

  return { 
    slite: { 
      ...parsedSliteUrl, 
      token: options.sliteToken,
    }, 
    confluence: {
      ...parsedConfluenceUrl, 
      token: options.confluenceToken, 
      email: options.confluenceEmail,
      cloudId: options.confluenceCloudId,
      pageId: parentPageId,
    },
    dryRun: options.dryRun, 
    recursive: options.recursive,
    convert: options.convert,
    bypassDuplicateError: options.bypassDuplicateError,
  };
};
