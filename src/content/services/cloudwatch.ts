import type { ServiceEntry } from '../types';

/** Amazon CloudWatch: metrics, logs, alarms and dashboards. */
export const cloudwatchService: ServiceEntry = {
  schemaVersion: 1,
  id: 'cloudwatch',
  name: 'Amazon CloudWatch',
  shortName: 'CloudWatch',
  category: 'observability',
  difficulty: 'foundation',
  oneLiner: 'Metrics, logs, alarms and dashboards for everything you run on AWS',
  whatItDoes:
    'CloudWatch collects metrics, logs and events from AWS services and from your own code, so you can see what a system is doing and be told when it stops. A metric is a time series inside a namespace, an alarm watches one metric over a number of periods and changes state, and logs land in log groups you can query. Dashboards put the same data on one screen for an incident.',
  whenToUse: [
    'Alarm on something a user feels, such as error count or p95 latency above a threshold',
    'Keep application logs in a log group with a retention period you chose',
    'Watch queue depth, database free storage or an estimated bill',
    'Put the few metrics that matter on one dashboard for an incident call',
    'Publish your own business metric from application code so failures are visible next to the technical ones',
  ],
  whenNotToUse: [
    'Do not use CloudWatch as a long-term analytics store; export to S3 when you need to join or scan months of data',
    'Do not treat a dashboard as an alarm, because nobody is watching it at 03:00',
    'Do not expect memory or filesystem metrics from EC2 without installing the CloudWatch agent',
  ],
  keyConcepts: [
    {
      term: 'Namespace',
      definition:
        'The container that groups related metrics, such as AWS/EC2 or your own application name',
    },
    {
      term: 'Dimension',
      definition:
        'A name and value pair that identifies one time series, such as InstanceId=i-0abc123',
    },
    {
      term: 'Resolution',
      definition:
        'The granularity of a metric: standard resolution is one minute, and high-resolution metrics go down to one second',
    },
    {
      term: 'Basic and detailed monitoring',
      definition:
        'EC2 publishes metrics every five minutes by default, and detailed monitoring raises that to one minute for a charge',
    },
    {
      term: 'Alarm',
      definition:
        'A rule that compares one metric against a threshold over a number of periods and moves between OK, ALARM and INSUFFICIENT_DATA',
    },
    {
      term: 'Log group',
      definition:
        'The container for log streams that share retention, access and encryption settings',
    },
    {
      term: 'Metric filter',
      definition:
        'A pattern applied to log events that turns matching lines into a metric you can alarm on',
    },
    {
      term: 'Logs Insights',
      definition:
        'A query language over one or more log groups, billed by the volume of data each query scans',
    },
  ],
  practicalExample:
    'Watch the error rate of a load balancer with an alarm on HTTPCode_Target_5XX_Count in the AWS/ApplicationELB namespace, dimension LoadBalancer=app/acp-web/50dc6c495c0c9188, period 60 seconds, one evaluation period, threshold 5. Add a second alarm on TargetResponseTime at the p95 statistic with a threshold of 1 second. Send both to an SNS topic that pages the on-call engineer, and publish a custom metric FailedPayments in your own namespace so a business failure shows up beside the technical ones.',
  relatedServices: [
    {
      id: 'elb',
      why: 'Request count, target 5XX counts and target response time are the load balancer metrics incidents are diagnosed from',
    },
    {
      id: 'lambda',
      why: 'Invocations, errors, duration, throttles and concurrency are published per function, and its logs land in CloudWatch Logs',
    },
    {
      id: 'rds',
      why: 'Database CPU, free storage, connections and replica lag need alarms before they become an outage',
    },
    {
      id: 'sns',
      why: 'An alarm action publishes to an SNS topic, which is what turns a metric state change into a page',
    },
  ],
  costDrivers: [
    'Custom metrics, billed per metric per month, including the metrics your own alarms create from log filters',
    'Alarms, billed per alarm-month, with high-resolution alarms costing more',
    'Log ingestion per GB and log storage per GB-month, which depend on the retention you set',
    'Logs Insights queries, billed by the volume of data scanned',
    'API requests such as GetMetricData, and dashboards beyond the free allowance',
  ],
  commonMistakes: [
    {
      mistake: 'Alarming on CPU utilisation alone',
      consequence:
        'CPU is a cause, not a symptom: a service can be down at 10% CPU and healthy at 95%, so alarm on errors and latency as well',
    },
    {
      mistake: 'Leaving log retention at never expire',
      consequence:
        'Every log line is stored and billed indefinitely, and each query against months of data scans more and costs more',
    },
    {
      mistake: 'Assuming guest-level memory and disk metrics appear automatically',
      consequence:
        'EC2 does not publish memory or filesystem metrics from inside the guest without the CloudWatch agent, so those alarms stay in INSUFFICIENT_DATA',
    },
    {
      mistake: 'Setting an alarm period shorter than the metric resolution',
      consequence:
        'A one-minute metric cannot be evaluated every ten seconds, so the alarm has gaps or stays in INSUFFICIENT_DATA',
    },
  ],
  interviewQuestions: [
    {
      question: 'Why is an alarm stuck in INSUFFICIENT_DATA?',
      answer:
        'No datapoints arrived for the configured periods. The usual causes are a wrong dimension, such as a typed load balancer suffix, a metric that the resource does not publish, or a period shorter than the metric resolution. Confirm the metric with the exact namespace, dimension and period the alarm uses before you change any threshold.',
    },
    {
      question: 'What is the difference between a metric filter and a metric?',
      answer:
        'A metric filter runs a pattern over log events and publishes a metric when a line matches. The metric itself knows nothing about logs. Filters are how you alarm on something that only exists in text, such as OutOfMemoryError, and the metric they publish is billed like any custom metric.',
    },
    {
      question: 'How do you alert on what users feel rather than on infrastructure?',
      answer:
        'Use the signals from the edge: request rate, error rate, latency at p95 or p99, and saturation of the most constrained resource. On an Application Load Balancer that is RequestCount, HTTPCode_Target_5XX_Count, TargetResponseTime and HealthyHostCount. Alarm on errors and latency with an evaluation count that ignores single blips, and keep CPU as secondary context rather than the primary page.',
    },
  ],
  docsUrl:
    'https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch_concepts.html',
};
