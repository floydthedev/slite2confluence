const { program } = require('commander');

const { parseSliteUrl } = require('./slite/parse-slite-url');
const { parseConfluenceUrl } = require('./confluence/parse-confluence-url');

exports.parseCommand = function() {
  program
    .storeOptionsAsProperties(false)
    .passCommandToAction(false);

  let sliteUrl = null;
  let confluenceUrl = null;
  program
    .version('0.2.0')
    .arguments('<slite-url> <confluence-url>')
    .action((s, c) => { sliteUrl = s; confluenceUrl = c; })
    
  program
    .requiredOption(
      '--slite-token <slite-token>', 
      'Create a Slite API key in Settings > API. You can also set it via environment variable `SLITE_TOKEN`.', 
      process.env['SLITE_TOKEN']
    )
    .requiredOption(
      '--confluence-token <confluence-token>', 
      'Create an Atlassian API token. You can also set it via environment variable `CONFLUENCE_TOKEN`.', 
      process.env['CONFLUENCE_TOKEN']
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
    .option('--bypass-duplicate-error', 'Retry confluence page creation with a random string appended to the page title upon title duplicate error');

  const options = program.parse(process.argv).opts();

  return { 
    slite: { 
      ...parseSliteUrl(sliteUrl), 
      token: options.sliteToken,
    }, 
    confluence: {
      ...parseConfluenceUrl(confluenceUrl), 
      token: options.confluenceToken, 
      email: options.confluenceEmail,
      cloudId: options.confluenceCloudId,
    },
    dryRun: options.dryRun, 
    recursive: options.recursive,
    convert: options.convert,
    bypassDuplicateError: options.bypassDuplicateError,
  };
};
