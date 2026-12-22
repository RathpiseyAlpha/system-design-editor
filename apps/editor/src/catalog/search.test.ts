import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { emptyDiagram, isRole, parseDiagram, applyText, printText, roleInfo, ROLES, type DNode } from '@archboard/engine';
import { AWS_GROUP_NAMES, AWS_SERVICES, awsService, nodeTechnology, showNode, technologyChoices, technologyKey } from './packs.ts';
import { searchPalette, type PaletteItem } from './search.ts';

const nameOf = (i: PaletteItem) => (i.type === 'zone' ? i.name : i.shown.name);
const seen = new Map<string, PaletteItem[]>();
const results = (q: string) => seen.get(q) ?? seen.set(q, searchPalette(q).flatMap((s) => s.items)).get(q)!;
const first = (q: string) => { const i = results(q)[0]; return i ? nameOf(i) : null; };
const block = (role: string, technology?: DNode['technology']): DNode => ({ id: 'x', role, label: 'x', x: 0, y: 0, ...(technology ? { technology } : {}) });

describe('the AWS catalog', () => {
  it('has a unique id that a diagram file accepts, a real role and a known group for every service', () => {
    expect(AWS_SERVICES.filter((s) => !s.of).length).toBeGreaterThanOrEqual(300);
    expect(new Set(AWS_SERVICES.map((s) => s.id)).size).toBe(AWS_SERVICES.length);
    expect(new Set(AWS_SERVICES.map((s) => s.name)).size).toBe(AWS_SERVICES.length);
    for (const s of AWS_SERVICES) {
      expect(isRole(s.role), s.name).toBe(true);
      expect(AWS_GROUP_NAMES[s.group], s.name).toBeTruthy();
      expect(parseDiagram({ ...emptyDiagram(), nodes: [block(s.role, { pack: 'aws', product: s.id })] }).ok, s.name).toBe(true);
    }
  });

  it('uses a role that sends traffic, queues or stores data only for services that do', () => {
    // The role decides the simulation, so a new row in one of these categories has to be added here on purpose.
    const of = (category: string) => AWS_SERVICES.filter((s) => !s.of && roleInfo(s.role).category === category).map((s) => s.short).sort();
    expect(of('client')).toEqual(['Console app', 'DeepRacer', 'Elemental Link', 'ExpressLink', 'FreeRTOS']);
    expect(of('messaging')).toEqual(['Amazon MQ', 'EventBridge', 'Firehose', 'IoT Core', 'Kinesis', 'Kinesis Video', 'Kinesis family', 'MSK', 'SNS', 'SQS']);
    expect(of('database')).toEqual(['Athena', 'Aurora', 'Cloud Directory', 'CloudSearch', 'DocumentDB', 'DynamoDB', 'ElastiCache', 'FinSpace', 'HealthLake', 'Kendra',
      'Keyspaces', 'MemoryDB', 'Neptune', 'OpenSearch', 'Oracle@AWS', 'RDS', 'Redshift', 'SimpleDB', 'Timestream']);
  });

  it('has an icon for every service whose files are fetched (AWS icons are not in the repository)', () => {
    const none = AWS_SERVICES.filter((s) => !s.icon).map((s) => s.short);
    // AWS's package of 2026-07-31 has no icon for these: four early services and two newer than the package.
    expect(none.sort()).toEqual(['Context', 'Data Pipeline', 'Kiro', 'Migration Hub', 'SWF', 'SimpleDB']);
    const dir = new URL('../../../../design/icons/', import.meta.url);
    if (!existsSync(new URL('aws/services', dir))) return;
    for (const s of AWS_SERVICES) if (s.icon) expect(readFileSync(new URL(s.icon, dir), 'utf8'), s.name).toMatch(/<(path|polygon|rect|circle|g)\b/);
  });

  it('keeps a plain "aws" as each role\'s own product, and never shows one service as another', () => {
    expect(showNode(block('identity', { pack: 'aws' })).name).toBe('AWS IAM');
    expect(showNode(block('identity', { pack: 'aws', product: 'cognito' })).name).toBe('Amazon Cognito');
    expect(showNode(block('relational-db', { pack: 'aws', product: 'aurora' })).short).toBe('Aurora');
    expect(showNode(block('service', { pack: 'aws', product: 'bedrock' })).name).toBe('Amazon Bedrock');   // no default for this role
    expect(showNode(block('identity', { pack: 'aws', product: 'future-login' }))).toMatchObject({ name: 'future-login', kind: 'line' });
    expect(nodeTechnology(block('service'), 'aws')).toEqual({ pack: 'generic' });
    expect(awsService('kms')?.name).toBe('AWS Key Management Service');   // the short name typed in the text view
    expect(technologyKey({ pack: 'aws', product: 'rds' }, 'relational-db')).toBe('aws');
    expect(technologyKey({ pack: 'aws', product: 'rds' }, 'nosql-db')).toBe('aws:rds');   // typed in the text view: not DynamoDB
    expect(technologyKey({ pack: 'aws', product: 'kms' }, 'secrets')).toBe('aws:key-management-service');
    for (const role of Object.keys(ROLES)) {
      const keys = technologyChoices(role).map((c) => c.key);
      expect(new Set(keys).size, role).toBe(keys.length);
      for (const c of technologyChoices(role)) expect(technologyKey(c.technology, role)).toBe(c.key);
    }
  });

  it('round-trips through the text view', () => {
    const d = { ...emptyDiagram(), nodes: [{ ...block('identity', { pack: 'aws', product: 'cognito' }), label: 'login' }, { ...block('network-gateway', { pack: 'aws', product: 'internet-gateway' }), id: 'y', label: 'igw', x: 4 }] };
    const text = printText(d), r = applyText(emptyDiagram(), text);
    expect(text).toContain('aws:cognito');
    expect(r.ok && r.diagram.nodes.map((n) => n.technology)).toEqual(d.nodes.map((n) => n.technology));
  });
});

describe('palette search', () => {
  it.each([
    ['cognito', 'Amazon Cognito'], ['Cognito', 'Amazon Cognito'], ['user pool', 'Cognito user pool'], ['aurora', 'Amazon Aurora'], ['aurora postgres', 'Amazon Aurora PostgreSQL'],
    ['aurora serverless', 'Aurora Serverless'], ['alb', 'Application Load Balancer'], ['nlb', 'Network Load Balancer'], ['igw', 'Internet gateway'], ['rds', 'Amazon RDS'], ['ses', 'Amazon SES'],
    ['ecs', 'Amazon ECS'], ['kms', 'AWS Key Management Service'], ['msk', 'Amazon MSK'], ['sso', 'AWS IAM Identity Center'], ['quicksight', 'AWS Quick'], ['amazon connect', 'Amazon Connect Customer'], ['devops agent', 'AWS Ops Agent'], ['application migration service', 'AWS Transform MGN'], ['kiro', 'Kiro'], ['ai', 'Amazon Bedrock'], ['security agent', 'AWS Continuum'], ['spot instances', 'EC2 Spot Instance'], ['lambda functions', 'Lambda function'], ['Amazon MemoryDB for Redis', 'Amazon MemoryDB'], ['Amazon Keyspaces (for Apache Cassandra)', 'Amazon Keyspaces'], ['Amazon Simple Storage Service (S3)', 'Amazon S3'], ['sql server', 'Amazon RDS for SQL Server'], ['email', 'Amazon SES'], ['workflow', 'AWS Step Functions'], ['internet gateway', 'Internet gateway'], ['dax', 'DynamoDB Accelerator (DAX)'],
    ['glacier', 'Amazon S3 Glacier'], ['step functions', 'AWS Step Functions'], ['fargate', 'AWS Fargate'], ['lambda', 'AWS Lambda'], ['s3', 'Amazon S3'], ['ec2', 'Amazon EC2'],
    ['route53', 'Amazon Route 53'], ['dynamo db', 'Amazon DynamoDB'], ['cloud formation', 'AWS CloudFormation'], ['parameter store', 'Parameter Store'], ['mongodb', 'Amazon DocumentDB'],
    ['bedrock', 'Amazon Bedrock'], ['sagemaker', 'Amazon SageMaker'], ['cloudtrail', 'AWS CloudTrail'], ['guardduty', 'Amazon GuardDuty'], ['graphql', 'AWS AppSync'], ['eventbridge', 'Amazon EventBridge'],
    ['transit gateway', 'AWS Transit Gateway'], ['iot core', 'AWS IoT Core'], ['terminal', 'AWS Command Line Interface'],
    // zones, neutral blocks and open source keep their place
    ['vpc', 'Amazon VPC'], ['availability zone', 'Availability Zone'], ['public subnet', 'Public subnet'], ['queue', 'Queue'], ['load balancer', 'Load balancer'], ['bucket', 'Object storage'], ['container', 'Containers'], ['api', 'API gateway'], ['monitoring', 'Monitoring'], ['login', 'Identity'],
    ['postgres', 'PostgreSQL'], ['kafka', 'Apache Kafka'], ['redis', 'Redis (under its AGPLv3 option)'], ['minio', 'MinIO'], ['docker', 'Docker Engine (Moby)'], ['k8s', 'Kubernetes cluster'],
  ])('"%s" puts %s first', (q, name) => expect(first(q)).toBe(name));

  it('finds every service and part by its name, its short name and each of its search words', () => {
    const missed: string[] = [];
    for (const s of AWS_SERVICES) {
      for (const q of [s.name, s.short, s.id, ...s.words, ...(s.more ?? [])]) {
        if (!results(q).some((i) => i.type === 'block' && i.service?.id === s.id)) missed.push(`${s.name}: ${q}`);
      }
      const best = results(s.name)[0]!;
      if (nameOf(best) !== s.name) missed.push(`${s.name} is behind ${nameOf(best)}`);
    }
    expect(missed).toEqual([]);
  }, 30_000); // about 3,500 searches: slow only when the machine is busy

  it('finds every open-source product and neutral block by name', () => {
    for (const role of Object.keys(ROLES).filter((r) => r !== 'custom')) {
      for (const c of technologyChoices(role)) expect(results(c.shown.name).some((i) => i.type === 'block' && i.role === role && i.key === c.key), c.shown.name).toBe(true);
    }
  });

  it('needs every word, ignores case and punctuation, and says when nothing matches', () => {
    expect(results('aws graph database').map(nameOf)).toEqual(['Amazon Neptune', 'Neptune Analytics']);
    expect(results('zzzz')).toEqual([]);
    expect(results('***')).toEqual([]);
    expect(results('rds').map(nameOf)).not.toContain('OpenSearch Dashboards');
    expect(results('aws').length).toBeGreaterThan(400);
  });
});
