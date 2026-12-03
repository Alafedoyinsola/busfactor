// Unit tests for the pure Teamwork Graph response parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractConfluencePages } from '../src/engine/graph.js';

test('extractConfluencePages keeps unique titled Confluence pages only', () => {
  const data = {
    atlassianUserWorkQuery: {
      edges: [
        { node: { __typename: 'JiraWorkItem' } },
        { node: { __typename: 'ConfluencePage', id: 'p1', title: 'RB - Billing Health Monitoring', webUrl: 'https://x/wiki/1' } },
        { node: { __typename: 'ConfluencePage', id: 'p1', title: 'RB - Billing Health Monitoring', webUrl: 'https://x/wiki/1' } },
        { node: { __typename: 'ConfluencePage', id: 'p2', title: '' } },
        { node: { __typename: 'ConfluenceComment', id: 'c1' } },
        { node: null },
      ],
    },
  };
  assert.deepEqual(extractConfluencePages(data), [{ title: 'RB - Billing Health Monitoring', url: 'https://x/wiki/1' }]);
});

test('extractConfluencePages tolerates missing data', () => {
  assert.deepEqual(extractConfluencePages(null), []);
  assert.deepEqual(extractConfluencePages({}), []);
});
