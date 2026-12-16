/**
 * The simulator workbench kit.
 *
 * Every simulator composes these components so all six look and behave the
 * same: three-zone layout, dense resource rail, inspector forms, rule tables,
 * traces, findings, metrics and the activity log.
 *
 * ```ts
 * import { SimulatorWorkbench, RuleTable, TraceViewer } from '@modules/labs/simulators/shared';
 * ```
 *
 * Visual rules live in `kit.css` and come from `src/design-system/tokens.css`;
 * interactive primitives come from `@design`, never from raw markup.
 */
import './kit.css';

export { CidrInput } from './CidrInput';
export type { CidrInputProps } from './CidrInput';

export { EmptyZone } from './EmptyZone';
export type { EmptyZoneProps } from './EmptyZone';

export { InspectorHeader } from './InspectorHeader';
export type { InspectorHeaderProps } from './InspectorHeader';

export { MetricStrip } from './MetricStrip';
export type { MetricStripProps } from './MetricStrip';

export { FormRow } from './FormRow';
export type { FormRowProps } from './FormRow';

export { PortRangeInput } from './PortRangeInput';
export type { PortRangeInputProps } from './PortRangeInput';

export { ProtocolSelect } from './ProtocolSelect';
export type { ProtocolSelectProps } from './ProtocolSelect';

export { TagEditor } from './TagEditor';
export type { TagEditorProps } from './TagEditor';

export { CodeBlock } from './CodeBlock';
export type { CodeBlockProps } from './CodeBlock';

export { ConfirmAction } from './ConfirmAction';
export type { ConfirmActionProps } from './ConfirmAction';

export { useSimulatorOperation } from './useSimulatorOperation';
export type {
  SimulatorOperationApi,
  SimulatorOperationInput,
  UseSimulatorOperationOptions,
} from './useSimulatorOperation';

export { FindingPanel } from './FindingPanel';
export type { FindingPanelProps } from './FindingPanel';

export { JsonViewer } from './JsonViewer';
export type { JsonViewerProps } from './JsonViewer';

export { OperationLog } from './OperationLog';
export type { OperationLogProps } from './OperationLog';

export { RuleTable } from './RuleTable';
export type { RuleTableDirection, RuleTableProps, RuleTableRow, RuleVerdict } from './RuleTable';

export { TraceViewer } from './TraceViewer';
export type { TraceViewerProps } from './TraceViewer';

export { PropertyGrid } from './PropertyGrid';
export type { PropertyGridProps, PropertyItem } from './PropertyGrid';

export { ResourceList } from './ResourceList';
export type { ResourceListItem, ResourceListProps, ResourceStatus } from './ResourceList';

export { SimulatorWorkbench } from './SimulatorWorkbench';
export type { SimulatorWorkbenchProps, WorkbenchZone } from './SimulatorWorkbench';

export { StatusBadge } from './StatusBadge';
export type { StatusBadgeProps, StatusTone } from './StatusBadge';
