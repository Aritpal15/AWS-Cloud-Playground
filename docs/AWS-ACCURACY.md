# AWS accuracy notes and simulator rule spec

Owner: AWS specialist. Audience: whoever implements the six simulators (`s3`, `ec2`,
`vpc`, `iam`, `elb`, `security-groups`), the scenario authors, and anyone writing copy
that makes a claim about how AWS behaves.

This document is normative. Where the simulator and this document disagree, either the
simulator is wrong or this document needs a correction — never a silent third answer.

---

## 1. How the content was verified

`web_search` returns HTTP 401 in this session, so every fact below was read directly
from `docs.aws.amazon.com` with `web_fetch` on 2026-12-07. Pages actually fetched and
the claim each one settled:

| Page | Used for |
| --- | --- |
| [General purpose bucket naming rules](https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucketnamingrules.html) | Full S3 bucket-name rule set, reserved prefixes and suffixes, partition-wide uniqueness, name and Region immutability |
| [Retaining multiple versions of objects with S3 Versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html) | The three bucket states, `null` version, delete markers, every version billed |
| [Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html) | Allow-only semantics, default inbound/outbound, aggregation across groups, group referencing, rule-size accounting, 255-character description charset |
| [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html) | 60 rules per group per direction, 5 groups per interface, 20 NACL rules per direction, 200 NACLs, 5 VPCs, 200 subnets, 5 CIDR blocks, 5 NAT gateways per AZ, 200 route tables, 500 routes |
| [VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html) | `/16`–`/28` allowed range, forbidden ranges, canonicalisation, no resize |
| [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html) | `/16`–`/28` subnet range, the five reserved addresses and what each one is |
| [Control subnet traffic with network ACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html) | Stateless evaluation, rule numbers 1–32766, lowest number wins, one NACL per subnet, no filtering of DNS/IMDS |
| [Route table concepts](https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html) | Main route table, local route, one association per subnet |
| [Enable internet access for a VPC using an internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html) | Public subnet is defined by routing, one-to-one NAT by the gateway, no charge for the gateway |
| [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html) | Public vs private NAT gateway, Elastic IP requirement, outbound-only, per-subnet placement |
| [Target groups for your Application Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html) | Target types, one load balancer per group, deregistration delay 300 s default, first health check semantics |
| [Health checks for Application Load Balancer target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html) | Interval 5–300 s (default 30), timeout 2–120 s (default 5), thresholds 2–10 (defaults 5 and 2), matcher default 200, target states and reason codes, fail-open |
| [Network Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html) | Cross-zone default disabled, one IP per enabled AZ, idle timeouts |
| [Policy evaluation logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html) | Union of identity and resource policies in-account, boundary intersection, SCP intersection, explicit deny precedence |
| [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) | Memory 128–10,240 MB, timeout now 1,800 s, payload sizes, /tmp 512–10,240 MB, concurrency 1,000 |

Everything else in `src/content/services` cites a canonical AWS documentation URL that
was **not** re-fetched in this session. Those entries are written from long-standing,
stable service behaviour and are listed in §11 so a reviewer can spot-check them.

### 1.1 What this means for simulator copy

Do **not** reproduce AWS API error strings such as `InvalidBucketName` or
`InvalidParameterValue` as if they were quoted. AWS messages contain request IDs,
parameter paths and wording that changes. The simulator authors its own reason text in
the product voice, modelled on the mechanism AWS enforces. The reason text in §4–§9 is
authored text, not a transcript.

---

## 2. Global invariants

Every simulator must satisfy these before it is considered correct.

1. `evaluate` is pure and deterministic. Same state → same findings, same order, same
   metrics. No `Date.now()`, no `Math.random()`, no locale-dependent formatting.
2. A finding never appears without the evidence that justifies it. If a rule depends on
   a CIDR, a port, an ARN or an age, that value is in `evidence`.
3. Severity means the same thing everywhere:

   | Severity | Use for |
   | --- | --- |
   | `critical` | Data is reachable from the internet, a credential is exposed, or the design cannot recover from a single failure |
   | `high` | The workload breaks in a realistic failure, or a permission is far wider than the task needs |
   | `medium` | The design works but wastes money, or a control is missing that an audit would ask for |
   | `low` | Hygiene: naming, unused resources, missing tags, retention that is longer than needed |
   | `info` | A fact the learner should know, with nothing to fix |
   | `good` | A verified-correct configuration, shown deliberately so the report is not only bad news |

4. `FindingArea` is about the concern, not the resource: `connectivity` for routing and
   reachability, `permission` for IAM evaluation, `security` for exposure and
   encryption, `durability` for versioning/backup/retention, `availability` for
   zone-count and health, `cost` for spend, `configuration` for a value that is legal
   but wrong for its purpose.
5. Every denial is explained with numbered `TraceStep`s that name the component that
   made the decision — `Security group sg-db inbound`, `Network ACL acl-private inbound`,
   `Route table rtb-private`, `Identity policy acp-s3-read`. The steps follow the packet
   path, so the first step that fails is the first thing the packet actually met. For
   traffic arriving from the internet that means the **network ACL at the subnet boundary
   before the security group on the interface**; for traffic leaving an instance it means
   the **security group on the interface before the subnet's outbound network ACL**. A
   step that exists only to establish the return path is labelled as a return-path test,
   not as a forward-path route decision.
6. Reason text is sentence case, second person where a person acts, no exclamation
   marks, and it names the mechanism: "The subnet's network ACL denies 443 inbound, so
   the packet is dropped before the security group is evaluated." Not "Something went
   wrong."
7. Numbers in metrics are either exact from state, or a clearly-labelled model. If a
   metric is a price, it is a model price per unit, never "your bill".

---

## 3. Do not say this

The most common confident-and-wrong statements about AWS. Each row is a claim that must
not appear in a finding, hint, tooltip, scenario or doc page.

| Wrong | Right |
| --- | --- |
| "Security groups are stateless" / "NACLs are stateful" | Security groups are **stateful**; network ACLs are **stateless**. A security group allows the reply automatically; a NACL needs a rule for it. |
| "Add a deny rule to the security group" | Security groups have **allow rules only**. Deny exists on network ACLs, AWS WAF and Network Firewall. |
| "Security groups are attached to a subnet" | Security groups are attached to **network interfaces** (instances, load balancer nodes, database endpoints). Network ACLs attach to subnets. |
| "NAT Gateway is highly available across Availability Zones" | A NAT gateway is created in **one subnet in one Availability Zone**. High availability means one NAT gateway per zone. AWS has since added a regional NAT gateway feature; the simulator models the zonal gateway, which is the common design. |
| "An internet gateway costs money" | An internet gateway has **no charge**; you pay for public IPv4 addresses and data transfer. |
| "A subnet can span Availability Zones" | A subnet is exactly **one** Availability Zone. A VPC spans the Region. |
| "The route table uses the first matching route" | Routing uses the **most specific** (longest-prefix) match, whatever the order. |
| "The default route 0.0.0.0/0 catches VPC-internal traffic" | The `local` route for the VPC CIDR is more specific, so VPC traffic never leaves through 0.0.0.0/0. |
| "Making a subnet public is a subnet setting" | A subnet is public **because its route table sends 0.0.0.0/0 to an internet gateway**, and instances in it also need a public address. |
| "S3 is a filesystem" | S3 has a **flat key namespace**. "Renaming a folder" copies and deletes every object, and it is not atomic. |
| "S3 reads are eventually consistent" | Since December 2020, S3 offers **strong read-after-write consistency** for new PUTs and DELETEs, and strong consistency for list operations. Eventual consistency belongs to DynamoDB, read replicas, GSI reads and cross-Region replication. |
| "You can change the bucket Region later" | A bucket's name and Region are **fixed at creation**. |
| "Bucket names are case-insensitive" | Bucket names are **lower-case only** and unique across every account in the partition. |
| "Object Lock can be turned on later" | Object Lock must be enabled **when the bucket is created**, with versioning. |
| "Deleting an object in a versioned bucket deletes the data" | It writes a **delete marker**; the data stays and keeps billing. |
| "An explicit allow overrides an explicit deny" | **Deny wins**, in every policy type, including boundaries and SCPs. |
| "IAM policies grant access by default" | The default is **implicit deny**. Access exists only where a statement allows it and nothing denies it. |
| "A permissions boundary grants permissions" | A boundary **only limits**. Effective permissions are the intersection of the boundary and the identity policies. |
| "A managed service is secure by default" | The **shared responsibility model** applies: AWS secures the service, you secure its configuration, access and data. |
| "Multi-AZ RDS is for read scaling" | Multi-AZ is for **availability**; the standby serves no reads. Read scaling is a read replica, which is asynchronous and manual to promote. |
| "Lambda runs a function for up to 15 minutes" | The cap is now **1,800 seconds (30 minutes)**. Many tutorials still say 900 s; do not copy them. |
| "An ALB has a static IP address" | A **Network Load Balancer** has one static IP per enabled Availability Zone. An ALB's DNS name resolves to load balancer nodes and can change. |
| "A load balancer will not send traffic to unhealthy targets" | If **every** target is unhealthy, the load balancer **fails open** and sends traffic to all of them. |
| "NACL rules are evaluated in the order you created them" | Evaluated from the **lowest rule number** upward, first match wins. |
| "Stopping an EC2 instance keeps its public IP" | The public IPv4 address is **released on stop**; an Elastic IP is what stays. |
| "An AMI is global" | An AMI is **regional**; the same image must be copied to another Region. |
| "Instance store is just slower EBS" | Instance store is **ephemeral**: it is lost on stop and terminate. |

---

## 4. S3 simulator

### 4.1 Behaviours to reproduce

1. Bucket-name validation, complete rule set, including reserved prefixes and suffixes
   ([bucketnamingrules](https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucketnamingrules.html)).
2. Global uniqueness inside a simulated partition: keep a seeded list of taken names
   (`acp-labs-site`, `logs`, `backups`, `www`) so a collision is demonstrable.
3. Bucket Region is fixed at creation; the UI may not offer a Region change.
4. Versioning has three states: unversioned, enabled, suspended. Enabling is one-way —
   a bucket can be suspended but never returns to unversioned. Objects written before
   enabling carry version ID `null`; a write in a suspended bucket overwrites the `null`
   version.
5. Delete behaviour is state-dependent: in an unversioned bucket the object is removed;
   in a versioned bucket a delete marker becomes the current version.
6. Every version is a complete object and is billed in full.
7. Block Public Access is a set of switches that can override a bucket policy; with
   `BlockPublicPolicy` on, a policy that grants public access is rejected.
8. Two policy types decide access: the identity policy attached to a simulated principal
   and the bucket policy on the bucket. In-account, the allows union; an explicit deny in
   either wins — the same evaluation the IAM simulator implements.
9. Lifecycle rules act on age and state: transition, expiration of current versions
   (delete marker when versioned), expiration of noncurrent versions, abort incomplete
   multipart uploads.
10. Storage classes with different unit costs and different retrieval fees; transitions
    are per object or per prefix rule.
11. Object Lock requires versioning and is only settable at creation.
12. Encryption modes: SSE-S3, SSE-KMS (with a simulated key policy gate), SSE-C is out
    of scope.

### 4.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| Bucket name length | 3–63 characters |
| Allowed characters | lower-case `a-z`, digits `0-9`, `.`, `-` |
| First and last character | letter or digit |
| Adjacent periods | rejected (`example..com`) |
| IP-address form | rejected (`192.168.5.4`) |
| Reserved prefixes | `xn--`, `sthree-`, `amzn-s3-demo-` |
| Reserved suffixes | `-s3alias`, `--ol-s3`, `.mrap`, `--x-s3`, `--table-s3` |
| `-an` suffix | only valid for an account-regional namespace name; the simulator rejects it as a normal name |
| Uniqueness | unique across all accounts in the simulated partition |
| Name and Region | immutable after creation |
| Object key | 1–1,024 bytes UTF-8; the simulator may cap the displayed key at 120 characters |
| Object size | up to 5 TB; the simulator caps uploads at 100 MB and says so |
| Versioning | enabled → suspended is allowed; suspended → enabled is allowed; neither → unversioned |
| Lifecycle age | integer ≥ 1 day; transition before expiration or the rule is rejected |
| Object Lock | only at bucket creation, requires versioning enabled |

### 4.3 Failure modes and the exact reason text

- **Underscore in the name** — "`acp_labs_reports` contains an underscore. Bucket names
  use only lower-case letters, numbers, periods and hyphens."
- **Trailing hyphen** — "`acp-labs-reports-` ends with a hyphen. A bucket name must begin
  and end with a letter or a number."
- **IP-address form** — "`192.168.5.4` is formatted as an IP address, which a bucket name
  may not be."
- **Too short or too long** — "A bucket name is between 3 and 63 characters. `s3` is too
  short and the 64-character name is too long."
- **Name taken** — "`acp-labs-site` already exists in this partition. Bucket names are
  unique across every account, so the name cannot be reused."
- **Public policy blocked** — "Block Public Access is on for this account, so a bucket
  policy that grants access to `*` is rejected."
- **Explicit deny** — "The bucket policy denies `s3:PutObject` to this principal.
  An explicit deny in the bucket policy overrides the allow in the identity policy."
- **Delete marker** — "Versioning is enabled, so the delete wrote a delete marker. The
  object is still stored, it is still billed, and the marker can be removed to restore
  the previous version."
- **Suspended versioning write** — "Versioning is suspended, so this write replaced the
  object's `null` version instead of adding a new version."
- **Object Lock too late** — "Object Lock can only be enabled when the bucket is created.
  Create a new bucket with Object Lock and copy the objects into it."
- **Noncurrent versions billed** — "The lifecycle rule expires current objects but there
  is no rule for noncurrent versions, so every overwritten copy stays and keeps billing."
- **SSE-KMS without decrypt** — "The object is encrypted with a KMS key, and this
  principal has no `kms:Decrypt`. The read fails even though `s3:GetObject` is allowed."

### 4.4 Deliberate simplifications

- One partition (`aws`), one simulated account set; no account-regional namespaces.
- No real multipart upload; the 100 MB cap stands in for the 5 TB object limit.
- No transfer acceleration, Requester Pays, Object Lambda or access points.
- Lifecycle and transitions are evaluated instantly for the report, not on a scheduler;
  the UI shows "would transition" rather than a date-dependent state.
- Storage-class retrieval delays (Glacier restore minutes to hours) are shown as a
  stated attribute, never simulated as a waiting state.
- Prices are model unit costs per GB-month and per request, labelled as a model.
- SSE-C, cross-Region replication timing and inventory reports are out of scope.

---

## 5. EC2 simulator

### 5.1 Behaviours to reproduce

1. Launch validation against Region, AMI and Availability Zone coherence.
2. Instance-type catalogue: family, generation, size, vCPU and memory, with at least
   `t3.micro`, `t3.small`, `m5.large`, `m5.xlarge`, `c7g.large`, `r6i.large`; mark which
   are burstable.
3. AMIs are regional. A launch in a different Region than the AMI is rejected.
4. The subnet decides the Availability Zone; a launch cannot name a conflicting zone.
5. A security group must belong to the same VPC as the subnet.
6. Stop versus terminate: EBS root volume persists across stop, instance store does not,
   the public IPv4 address is released on stop, the instance ID is never reused after
   termination.
7. Burstable CPU credits accrue below baseline and deplete above it; at zero balance the
   instance runs at baseline unless unlimited mode is on.
8. User data runs on first boot, not on every start.
9. An attached instance profile is what grants AWS API access; no keys on disk.
10. Reachability of the instance follows the VPC and security group simulators exactly —
    do not reimplement routing, call into `src/simulation/net`.

### 5.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| Instance type | must exist in the catalogue and be offered in the chosen Region; not every type is available in every Availability Zone |
| AMI | must exist in the same Region as the launch; `ami-` plus 8 or 17 hex characters |
| Availability Zone | one of the Region's zones; must match the subnet's zone |
| Subnet | required for a non-default VPC launch; must exist in the selected VPC |
| Security group | must belong to the same VPC as the subnet |
| Key pair | required for a Linux launch in the console flow; optional when the AMI needs no login |
| Root volume | gp3 or gp2, 1–16,384 GiB; gp3 baseline 3,000 IOPS and 125 MiB/s, IOPS and throughput can be raised within the volume maximum; a restored snapshot sets the minimum size |
| Public IPv4 | cannot be requested for a subnet that does not map public addresses unless the launch overrides it |
| Tags | key 1–128 characters, value up to 256, `aws:` prefix reserved |

### 5.3 Failure modes and the exact reason text

- **Zone mismatch** — "`subnet-0f1e2d3c` is in `us-east-1b`, but the launch named
  `us-east-1a`. A subnet exists in exactly one Availability Zone, so the launch is
  rejected."
- **AMI in another Region** — "`ami-0abc123` was created in `eu-west-1`, and AMIs are
  regional. Copy the image into `us-east-1` first."
- **Security group in another VPC** — "`sg-0a1b2c3d` belongs to `vpc-0aaa111`, but the
  subnet is in `vpc-0bbb222`. A security group can only be attached inside its own VPC."
- **Volume too small** — "A gp3 volume must be at least 1 GiB. `0.5` GiB is below the
  minimum."
- **No egress** — "The instance has no public IPv4 address, and its subnet's route table
  has no `0.0.0.0/0` route to a NAT gateway, so it cannot reach the package repository."
- **Address changed after stop** — "Stopping the instance released its public IPv4
  address. The address on start is a different one unless an Elastic IP is attached."
- **Instance store lost** — "Instance store volumes live on the host. Stopping the
  instance discarded the data on them, and starting it gives empty disks."
- **Credits exhausted** — "The CPU credit balance is empty, so a `t3.micro` is limited to
  its 10 percent baseline until credits accrue again."
- **Keys on disk** — "Credentials are stored in `/home/ec2-user/.aws/credentials` on the
  instance. An attached IAM role would supply short-lived credentials instead."
- **Terminate deletes the root volume** — "Terminating the instance deleted the root EBS
  volume, because `DeleteOnTermination` is enabled by default."

### 5.4 Deliberate simplifications

- No boot process, no SSH, no package installation; reachability is evaluated as
  configuration, not as a live network.
- No Spot market pricing simulation; Spot is one launch mode with an interruption note.
- No Nitro/ENA/placement-group effects; network bandwidth is displayed from the catalogue
  and never modelled.
- Billing is a model: instance-hour rate per type plus EBS GB-month. Real pricing varies
  by Region, OS, tenancy and agreement.
- The AMI list is seeded; it does not reflect a real Region catalogue.
- No hibernation, no Dedicated Hosts, no Capacity Reservations, no Auto Scaling.

---

## 6. VPC simulator

### 6.1 Behaviours to reproduce

1. VPC CIDR range `/16`–`/28`, canonicalised, immutable after creation
   ([vpc-cidr-blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
2. Subnets inside the VPC range, `/16`–`/28`, non-overlapping, one Availability Zone each.
3. Five reserved addresses per subnet: network address, `.1` VPC router, `.2` DNS, `.3`
   future use, last address broadcast.
4. Every subnet is associated with exactly one route table; the `local` route for the VPC
   CIDR always exists and cannot be deleted.
5. An internet gateway is attached to the VPC (one per VPC) and gives no internet access
   on its own.
6. A NAT gateway is created in a public subnet, requires an Elastic IP, and only allows
   connections initiated inside the VPC.
7. Public subnet = route table with `0.0.0.0/0` → internet gateway. Private subnet = no
   such route.
8. Longest-prefix match decides routing; `local` beats `0.0.0.0/0`.
9. Network ACLs are stateless, evaluated at the subnet boundary, lowest rule number
   first, with allow and deny.
10. Security groups are stateful, evaluated at the interface, allow-only.
11. A deleted gateway leaves its routes in `blackhole` state rather than silently
    falling back.
12. The VPC's **default** network ACL allows all traffic in both directions; a custom
    network ACL denies everything until rules are added. The fallback reason for an
    unmatched packet says "this ACL has no catch-all allow", never "network ACLs deny by
    default", because the first half of that sentence would be false for the default ACL.
13. An **internet gateway is the entry hop for inbound traffic and the exit hop for
    outbound traffic**. It forwards between the internet and the subnet; it does not
    deliver a packet to a network interface. A trace may name the gateway inside the
    route-lookup step, or as the first inbound / last outbound hop, but a "delivered to
    the interface" step belongs to the interface or subnet, after the filters.

### 6.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| VPC CIDR length | `/16` to `/28` inclusive |
| VPC CIDR forbidden ranges | `0.0.0.0/8`, `127.0.0.0/8`, `169.254.0.0/16`, `224.0.0.0/4` |
| VPC CIDR form | canonical: host bits must be zero (`10.20.0.5/16` is canonicalised to `10.20.0.0/16` or rejected with a note) |
| Subnet CIDR | `/16` to `/28`, inside the VPC range, non-overlapping with every other subnet in the VPC |
| Subnet capacity | usable addresses = block size − 5 |
| Route target reachability | a route may only point at a gateway or interface that exists in this VPC |
| Route destination duplication | rejected: a second **static** route with the same destination already in the table cannot be created, and the local route's destination is reserved. Do not resolve a tie — refuse the duplicate. Propagated routes (Site-to-Site VPN) are out of scope, so the simulator does not model a static route overriding a propagated one of the same destination |
| Internet gateway per VPC | at most one |
| NAT gateway placement | must be in a subnet whose route table sends `0.0.0.0/0` to an internet gateway |
| NAT gateway Elastic IP | required at creation |
| Route table per subnet | exactly one association |
| Network ACL rules | rule numbers 1–32766, unique per direction, allow or deny, 20 rules per direction by default |
| Network ACL association | one per subnet; associating a new one removes the old one |
| Reserved addresses | cannot be assigned to a resource |

### 6.3 Failure modes and the exact reason text

- **Range too small** — "A VPC IPv4 range must be between `/16` and `/28`. `/29` leaves
  only 8 addresses, so it is rejected."
- **Overlap** — "`10.20.11.0/24` overlaps the existing subnet `10.20.10.0/24`. Subnets in
  one VPC cannot overlap."
- **No default route** — "The route table for `app-private-1a` has only the local route.
  Without a `0.0.0.0/0` route to a NAT gateway, the instance has no path to the internet."
- **Gateway alone is not access** — "An internet gateway is attached to the VPC, but this
  subnet's route table has no `0.0.0.0/0` route to it, so the subnet is still private."
- **No public address** — "The subnet routes `0.0.0.0/0` to the internet gateway, but the
  instance has no public IPv4 address, so return traffic has nowhere to go."
- **NAT gateway in a private subnet** — "`nat-0a1b2c` is in `app-private-1a`, whose route
  table has no route to an internet gateway. A NAT gateway must sit in a public subnet."
- **NAT gateway in the wrong zone (warning, not error)** — "The default route points at a
  NAT gateway in `us-east-1b` while this subnet is in `us-east-1a`. AWS accepts the
  route, but every byte crosses Availability Zones and is billed, and a failure of
  `us-east-1b` removes the only egress path."
- **ACL blocks before the group** — "The subnet's network ACL has no inbound rule for 443
  and its final `*` rule denies, so the packet is dropped at the subnet boundary before
  the security group is evaluated."
- **Stateless reply dropped** — "The network ACL allows inbound 443 but has no outbound
  rule for 1024-65535, so the reply is dropped. Network ACLs are stateless and need a
  rule for each direction."
- **Address exhaustion** — "`app-private-1a` is a `/28` with 11 usable addresses and 11
  network interfaces, so the 12th launch cannot get a private address."
- **Blackhole route** — "The route `0.0.0.0/0 → igw-0ff11` is in `blackhole` state because
  the internet gateway was deleted. Traffic that matches it is dropped."
- **Overlapping VPC ranges** — "`10.20.0.0/16` and `10.20.0.0/16` cannot be peered.
  Overlapping ranges cannot be fixed after creation."

### 6.4 Deliberate simplifications

- One Region, three Availability Zones, one VPC subnet range model; no IPv6, no BYOIP.
- No VPC peering, transit gateway, PrivateLink or Site-to-Site VPN. Cross-VPC references
  are rejected with a stated reason rather than modelled.
- One NAT gateway model: the zonal public NAT gateway. The newer regional NAT gateway is
  out of scope and must not be implied.
- Elastic IPs are unlimited in the simulation; the real default quota is 5 per Region.
- Flow logs, traffic mirroring, Reachability Analyzer and Network Firewall are not
  modelled.
- Subnet "public" status is derived, never stored as a separate boolean that can disagree
  with the route table.

---

## 7. IAM simulator

### 7.1 Behaviours to reproduce

1. Policy document structure: `Version` (`2012-10-17`), `Statement` (object or array),
   `Effect` (`Allow` | `Deny`), `Action`/`NotAction`, `Resource`/`NotResource`,
   `Condition`.
2. Evaluation order: authentication → collect applicable policies → explicit deny wins →
   otherwise union of allows for in-account identity + resource policies → implicit deny.
3. Permissions boundary intersection ([policy evaluation logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html)).
4. Cross-account access needs an allow in the resource policy **and** an allow in the
   caller's identity policy.
5. Role trust policy (who may assume) is separate from the permissions policy (what the
   session may do). Both are required for a successful call.
6. Wildcards: `*` (any run of characters) and `?` (one character) in actions and
   resources, including `NotAction`/`NotResource`.
7. Condition operators used in this library: `StringEquals`, `StringLike`, `Bool`
   (`aws:SecureTransport`, `aws:MultiFactorAuthPresent`), `IpAddress`, `ArnLike`,
   `DateLessThan`. Unknown operators are rejected at parse time, not silently ignored.
8. An instance profile is a role attached to an EC2 instance; the workload gets
   temporary credentials, not keys.
9. `sts:AssumeRole` is the action a trust policy allows; a principal that cannot assume
   the role never reaches the permissions policy.

### 7.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| Policy document size | 6,144 characters including whitespace, per document |
| `Version` | `2012-10-17` (the older `2008-10-17` is accepted with an `info` finding) |
| `Effect` | `Allow` or `Deny`, case-sensitive |
| `Action` | `service:Action`, `*`, or a wildcard within a segment; unknown services are rejected |
| `Resource` | ARN of the form `arn:partition:service:region:account:resource` or `*`; a bare bucket name is rejected |
| `Principal` | required in a resource policy, forbidden in an identity policy |
| Condition operator | must be in the supported list above |
| Identity policy attached to a resource | rejected: a bucket policy cannot be attached to a user |
| Boundary without an identity policy | allowed, and it grants nothing (that is the lesson) |
| Trust policy without `sts:AssumeRole` | rejected |
| Managed policies per identity | capped at 10 in the simulation; the real quota is also 10 by default and adjustable |

### 7.3 Failure modes and the exact reason text

- **Implicit deny** — "No attached policy allows `s3:PutObject` on
  `arn:aws:s3:::acp-uploads/report.csv`, so the request is implicitly denied."
- **Explicit deny wins** — "`s3:GetObject` is allowed by `acp-s3-read`, but statement
  `DenyOutsideOfficeRange` in `acp-office-only` denies it for this address. An explicit
  deny overrides every allow."
- **Boundary ceiling** — "The identity policy allows `iam:CreateUser`, but the permissions
  boundary `acp-dev-boundary` does not. Effective permissions are the intersection, so
  the call is denied."
- **Trust policy mismatch** — "The trust policy of `acp-reports-reader` allows only
  `lambda.amazonaws.com` to assume it. `arn:aws:iam::111122223333:user/ana` cannot assume
  the role, so the permissions policy is never evaluated."
- **Cross-account gap** — "The bucket policy allows account `222233334444`, but the
  caller's identity policy in that account does not allow `s3:GetObject`. Cross-account
  access needs an allow on both sides."
- **Wildcard overreach** — "`Action: \"*\"` on `Resource: \"*\"` grants every action on
  every resource in the account, which is far wider than reading one prefix."
- **Condition not met** — "The statement requires `aws:MultiFactorAuthPresent` to be true
  and this session did not use MFA, so the statement does not apply."
- **Missing instance profile** — "The instance has no instance profile, so the SDK finds
  no credentials in the metadata service and every AWS call fails."
- **Boundary without allow** — "A permissions boundary only limits. This role has a
  boundary but no identity policy, so it can do nothing."

### 7.4 Deliberate simplifications

- No AWS Organizations hierarchy, no SCPs beyond a single optional ceiling, no RCPs.
- No session policies, no role chaining, no SAML/OIDC federation, no permission sets.
  The IAM engine supports session policies as another intersection layer; no simulator UI
  produces one, so nothing in the product claims or exercises them.
- Policy variables (`${aws:username}`) are not evaluated; a document containing one is
  rejected with a stated reason rather than mis-evaluated.
- Only the six condition operators above; anything else is a parse error.
- ARN matching is string matching with wildcards; no service-specific resource grammar.
- No CloudTrail-style history, no Access Analyzer heuristics beyond unused-action counts
  that the scenario authors provide.

---

## 8. ELB simulator

### 8.1 Behaviours to reproduce

1. Layers: Application Load Balancer (HTTP/HTTPS/gRPC, host and path rules, Lambda
   targets), Network Load Balancer (TCP/UDP/TLS, one static IP per enabled zone). Classic
   Load Balancer appears only as a deprecated option with an `info` finding.
2. A listener has a protocol, a port and a default action; listener rules have a priority
   and the first matching rule wins.
3. A target group has a target type, a protocol, a port and its own health check; a target
   group belongs to one load balancer.
4. Health check semantics: interval, timeout, success codes, healthy and unhealthy
   thresholds, and the five target states `initial`, `healthy`, `unhealthy`, `unused`,
   `draining` ([health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)).
5. Defaults: protocol HTTP, port = target port, path `/`, interval 30 s, timeout 5 s,
   healthy threshold 5, unhealthy threshold 2, success code 200.
6. Deregistration delay 300 s by default; a deregistered target leaves rotation at once
   and drains in-flight requests.
7. Fail-open: when every target in every enabled zone is unhealthy, traffic goes to all of
   them anyway.
8. Cross-zone load balancing: enabled by default on an ALB, disabled by default on an NLB.
9. A target's Availability Zone must be enabled on the load balancer, or the target
   reports `unused`.
10. Health checks originate from the load balancer nodes, so target reachability depends
    on the security group of the target, the network ACL of its subnet, and the route
    table. Reuse `src/simulation/net`; do not reimplement it.

### 8.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| Listener port | 1–65535, integers only |
| Listener protocol | HTTP or HTTPS for an ALB; TCP, UDP or TLS for an NLB |
| Listener duplication | one listener per protocol/port pair |
| Rule priority | 1–50,000, unique per listener; the default action has no priority |
| Rule conditions | at least one of host-header, path-pattern, http-header, http-request-method, source-ip; path patterns are case-sensitive and support `*` and `?` |
| Target group name | up to 32 characters, letters, digits and hyphens, must not begin or end with a hyphen |
| Target port | 1–65535, overridable per registered target |
| Target type | `instance`, `ip` or `lambda`; impossible to change after creation |
| Health check interval | 5–300 s, default 30 s |
| Health check timeout | 2–120 s, default 5 s |
| Healthy threshold | 2–10, default 5 |
| Unhealthy threshold | 2–10, default 2 |
| Success codes | 200–499, default 200; a range like `200-299` is allowed |
| Deregistration delay | 0–3,600 s, default 300 s |
| Cross-zone | ALB default on, NLB default off |
| Duplicate target | registering the same target on the same port twice is rejected |

### 8.3 Failure modes and the exact reason text

- **Wrong target port** — "The target group sends health checks to port 8080, and the
  application listens on 80, so every check is refused and the target stays unhealthy."
- **Success code mismatch** — "The health check path `/healthz` answers 302, and the
  success code is 200 only, so each check fails with a response code mismatch."
- **Security group gap** — "`sg-app` has no inbound rule that allows port 8080 from
  `sg-lb`, so the load balancer's health checks are dropped at the target interface."
- **Private subnet with no path to the load balancer** — "The target's subnet route table
  has no route that covers the load balancer node addresses, so health check packets
  never reach the target."
- **Zone not enabled** — "The target is in `us-east-1c`, which is not an enabled
  Availability Zone on this load balancer, so the target reports `unused`."
- **No rule matches** — "No listener rule matches `Host: api.example.com` and the default
  action returns a fixed 404, so the request never reaches a target group."
- **Everything unhealthy** — "Every target in both enabled zones is unhealthy, so the load
  balancer fails open and sends traffic to all of them."
- **Single zone** — "The load balancer is enabled in two zones but every target is in
  `us-east-1a`. The second zone can serve no traffic, and a failure of `us-east-1a` takes
  the whole service down."
- **Drain cut short** — "Deregistration delay is 0 seconds, so in-flight requests are cut
  when the target leaves. The 300-second default exists to let them finish."
- **Health check on a WebSocket-only path** — "Health checks do not support WebSockets.
  Point the check at an HTTP path that answers with a success code."

### 8.4 Deliberate simplifications

- Only ALB and NLB; gateway load balancers, zonal shift and capacity-unit reservations are
  out of scope.
- Latency of the health check is treated as pass or fail; no real request is simulated.
- The load balancer distribution algorithm is display-only (round robin), so the report
  never claims a specific distribution percentage.
- A newly registered target is treated as healthy after `healthyThreshold` consecutive
  successes. The AWS documentation says a target enters service after the first
  successful health check irrespective of the configured threshold; the stricter model is
  deliberate so the threshold control visibly changes the outcome, and this difference is
  stated in the UI.
- Whether the API rejects `HealthCheckTimeoutSeconds ≥ HealthCheckIntervalSeconds` was not
  verified this session. Treat it as a **warning**, not a hard validation error.
- Access logs, WAF association, mTLS and Lambda target invocation are out of scope.

---

## 9. Security groups simulator

### 9.1 Behaviours to reproduce

1. Stateful: return traffic for an allowed connection is permitted regardless of outbound
   rules. The report must say "stateful" and never "stateless"
   ([security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
2. Allow rules only. A rule with `Effect: Deny` is a rejected operation, not a finding.
3. A new group has no inbound rules and one outbound rule that allows all traffic.
4. Removing every outbound rule blocks new egress but does not break an established
   connection.
5. Rules from every group attached to the same interface are aggregated.
6. Security group referencing matches interfaces that carry the referenced group, in the
   same VPC, a peered VPC, or across a transit gateway for inbound rules.
7. Quotas: 60 inbound rules and 60 outbound rules per group per IP family, 5 groups per
   network interface. Both are adjustable, so a raised limit is a valid state.
8. A rule that references a prefix list counts as the prefix list's size; a group
   reference counts as one rule whatever the group's size.
9. Security groups cannot block DNS to the Route 53 Resolver, or traffic to the instance
   metadata service. Say so rather than modelling a block that cannot happen.
10. A group reference does not copy rules; it matches the interfaces.

### 9.2 Validation rules (exact)

| Rule | Enforced value |
| --- | --- |
| Protocol | `tcp`, `udp`, `icmp`, `icmpv6` or `-1` (all) |
| Port range | 0–65535, `from` ≤ `to`; ignored for `-1`, required for `tcp`/`udp` |
| ICMP | type and code required when protocol is `icmp` |
| Source/destination | CIDR block, single `/32` or `/128`, prefix list or security group |
| CIDR form | host bits must be zero; `10.20.11.5/24` is rejected and the report suggests `10.20.11.0/24` (see §11 — AWS may canonicalise instead) |
| Rule duplication | rejected: "The specified rule already exists" |
| Rule count | 60 per direction per group by default; the 61st is rejected with the limit named |
| Groups per interface | 5 by default; the 6th attachment is rejected |
| Description | up to 255 characters, allowed set `a-z A-Z 0-9 . _ - : / ( ) # , @ [ ] + = ; { } ! $ *` |
| Group reference scope | same VPC, peered VPC, or transit gateway for inbound; other VPCs rejected |
| Deny rule | rejected; there is no deny effect |

### 9.3 Failure modes and the exact reason text

- **No matching rule** — "`sg-db` allows 3306 from `192.168.0.0/16`, but `app-1a` connects
  from `10.20.11.34`. No rule matches, and a security group denies everything it does not
  explicitly allow."
- **Reference to a group nobody carries** — "The rule names `sg-app`, but `worker-2b` has
  only `sg-worker` attached, so the reference does not match it."
- **Cross-VPC reference** — "`sg-data` is in `vpc-0bbb222` and this group is in
  `vpc-0aaa111`, with no peering between them. A group reference cannot cross VPCs."
- **Deny is impossible** — "Security groups have no deny rules. Remove the allow rule, or
  filter the traffic with a network ACL on the subnet."
- **Stateful reply allowed** — "The inbound rule for 443 is enough. `sg-web` is stateful,
  so the reply is permitted without a matching outbound rule."
- **Established connection survives** — "Removing the outbound rule for 443 stopped the
  next connection, but the connection already open keeps working because its flow is
  tracked."
- **Egress removed** — "`sg-app` has no outbound rules, so new connections to the package
  mirror fail. Responses to allowed inbound requests still leave."
- **Rule limit reached** — "`sg-app` already has 60 inbound rules, the default quota, so
  the new rule is rejected. Reuse the range, use a prefix list, or request a quota
  increase."
- **Interface limit reached** — "`web-1a` already carries 5 security groups, the default
  quota per network interface, so the sixth attachment is rejected."
- **Middlebox reference** — "Traffic is routed through the inspection appliance, so the
  peer group reference never matches. Allow the appliance's address or subnet instead."
- **Open management port** — "`sg-web` allows 22 from `0.0.0.0/0`. Anyone on the internet
  can reach SSH, and the only control left is authentication."

### 9.4 Deliberate simplifications

- IPv4 only; IPv6 rules and prefix lists are named but not modelled.
- No connection-tracking timer state; "established connection" is a per-scenario fact.
- AWS's "stale rule" behaviour with deleted referenced groups is not modelled; a reference
  to a deleted group is simply invalid.
- The middlebox limitation is demonstrated through scenario text, not through a full
  routing model.
- Quota increases are a preset, not a request flow.

---

## 10. Cross-simulator contract

The two simulator agents must not each grow their own networking model. Shared rules live
once, in `src/simulation/net` and `src/simulation/iam`:

| Question | Answered by |
| --- | --- |
| Is this address inside this CIDR? | `src/simulation/net` |
| Do these two CIDRs overlap? | `src/simulation/net` |
| Which route matches this destination? | `src/simulation/net` (longest prefix wins) |
| Does this security group allow this packet? | `src/simulation/net` |
| Does this network ACL allow this packet in each direction? | `src/simulation/net` |
| Does any policy allow this action, and does any deny it? | `src/simulation/iam` |
| What does the boundary remove? | `src/simulation/iam` |

A finding's `docsUrl` must be the page that states the mechanism it describes. Use the
URLs in §1 and in each `ServiceEntry.docsUrl`; do not invent deep links that were not
checked.

---

## 11. Not verified, or simplified on purpose

Read this before writing any copy that goes beyond the tables above.

1. **AWS API error strings and error codes** were not reproduced. Every reason text in
   this document is authored copy describing the mechanism.
2. **Pricing** is deliberately absent as a number. Prices per instance-hour, per GB and
   per request change per Region and per agreement, so the content states what you pay
   for and never an amount.
3. **Lambda's maximum timeout** is 1,800 seconds per the quotas page fetched on
   2026-12-07. Many published tutorials still say 900 seconds. If a simulator shows a
   timeout control, the maximum is 30 minutes and the label should note that older
   material says 15.
4. **Regional NAT gateway** appeared as a feature page in the NAT gateway documentation.
   The simulator models the zonal public NAT gateway only, and no copy should imply a
   NAT gateway is zone-redundant by default.
5. **Security group CIDR canonicalisation**: this spec tells the simulator to reject a
   CIDR with non-zero host bits. AWS canonicalises VPC and subnet CIDRs, and some APIs
   reject the value instead; the exact behaviour per API was not verified. Treat the
   rejection as a teaching rule and keep the message neutral.
6. **ALB health check timeout vs interval**: the API constraints on their relationship
   were not verified. Treat as a warning.
7. **Managed policies per identity (10)** and **inline policy aggregate sizes** are the
   documented defaults but were not re-fetched this session; the simulator caps at 10 and
   the 6,144-character document size, both of which are the values in this spec.
8. **Service entries that were not re-fetched this session** — CloudFront, Route 53,
   Lambda (except quotas), RDS, DynamoDB, CloudWatch, ACM, KMS, SQS, SNS, ECS, EKS cite
   canonical AWS documentation URLs and state long-standing behaviour. Spot-check them
   before publishing anything as a benchmark. The most version-sensitive claims are:
   CloudFront invalidation allowance, ACM renewal timing, KMS request payload limit,
   DynamoDB 400 KB item size, SQS 256 KB message size, Lambda `/tmp` upper bound.
9. **S3 strong consistency** is stated as current behaviour; it is not simulated as a
   timing model, and no finding should claim a stale read.
10. **Instance type availability per Availability Zone** varies in reality and cannot be
    enumerated in a frontend simulation. The simulator's catalogue is seeded and the copy
    says so.
11. **Number of Availability Zones per Region** is presented as three, which is the common
    case for the Regions named in the app; some Regions have more.
12. **Route destination duplication**: AWS rejects a route whose destination already exists
    in the table, but the exact wording of that rejection was not fetched this session.
    The rule is in §6.2 and the simulator authors its own message.
13. **Trace ordering between network ACL and security group** is physically correct as
    written in §2.5 — the subnet boundary is crossed before the interface — but the verdict
    is identical either way, because both layers must allow. It is an ordering rule for
    explanation, not a behavioural rule.

---

## 12. Reviewing a simulator against this document

For each simulator, before it is called done:

- [ ] Every rule in its validation table is enforced, and the rejection message names the
      violated value.
- [ ] Every failure mode in its list is reachable from the UI in at most three actions.
- [ ] The denial trace names the component that decided, in order.
- [ ] No sentence in the simulator uses a claim from §3.
- [ ] Every simplification in §4.4–§9.4 is either true of the implementation or removed
      from this document.
- [ ] Severity values match the table in §2.
- [ ] `evaluate` is pure and covered by a test per failure mode.
