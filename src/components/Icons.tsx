import type { LucideIcon } from "lucide-react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bug,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  ClipboardPaste,
  Code2,
  Command,
  Copy,
  CopyPlus,
  CornerDownRight,
  File,
  FileArchive,
  FileCode2,
  FileCog,
  FileImage,
  FileJson,
  FilePlus2,
  FileText,
  Files,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Globe,
  Hammer,
  Info,
  Minus,
  Package,
  PanelBottom,
  PanelRight,
  Pencil,
  Play,
  Plus,
  RotateCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  SkipForward,
  Square,
  SquareTerminal,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";

interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

function icon(Component: LucideIcon, defaultStroke = 1.75) {
  return function Icon({
    size = 16,
    className,
    strokeWidth = defaultStroke,
  }: IconProps) {
    return (
      <Component
        size={size}
        className={className}
        strokeWidth={strokeWidth}
        aria-hidden="true"
      />
    );
  };
}

export const MinimizeIcon = icon(Minus);
export const MaximizeIcon = icon(Square);
export const RestoreIcon = icon(Copy);
export const FilesIcon = icon(Files);
export const SearchIcon = icon(Search);
export const GitBranchIcon = icon(GitBranch);
export const BugIcon = icon(Bug);
export const PythonIcon = icon(Code2);
export const SettingsIcon = icon(Settings);
export const TerminalIcon = icon(SquareTerminal);
export const PlayIcon = icon(Play);
export const StopIcon = icon(Square);
export const BuildIcon = icon(Hammer);
export const SaveIcon = icon(Save);
export const PlusIcon = icon(Plus);
export const CloseIcon = icon(X);
export const ChevronRightIcon = icon(ChevronRight);
export const ChevronDownIcon = icon(ChevronDown);
export const RefreshIcon = icon(RotateCw);
export const UndoIcon = icon(RotateCcw);
export const FolderIcon = icon(Folder);
export const FolderOpenIcon = icon(FolderOpen);
export const TrashIcon = icon(Trash2);
export const PencilIcon = icon(Pencil);
export const NewFileIcon = icon(FilePlus2);
export const NewFolderIcon = icon(FolderPlus);
export const ErrorIcon = icon(CircleAlert);
export const WarningIcon = icon(TriangleAlert);
export const InfoIcon = icon(Info);
export const PanelRightIcon = icon(PanelRight);
export const PanelBottomIcon = icon(PanelBottom);
export const StepOverIcon = icon(CornerDownRight);
export const StepIntoIcon = icon(ArrowDownToLine);
export const StepOutIcon = icon(ArrowUpFromLine);
export const ContinueIcon = icon(SkipForward);
export const PackageIcon = icon(Package);
export const CommandIcon = icon(Command);
export const GlobeIcon = icon(Globe);
export const CopyIcon = icon(Copy);
export const PasteIcon = icon(ClipboardPaste);
export const DuplicateIcon = icon(CopyPlus);

export function BreakpointIcon({ size = 16, className }: IconProps) {
  return (
    <Circle
      size={size}
      className={className}
      strokeWidth={0}
      fill="currentColor"
      aria-hidden="true"
    />
  );
}

const codeExtensions = new Set([
  "c",
  "cc",
  "cpp",
  "cxx",
  "h",
  "hh",
  "hpp",
  "hxx",
  "cs",
  "css",
  "go",
  "java",
  "js",
  "jsx",
  "kt",
  "kts",
  "lua",
  "php",
  "py",
  "rb",
  "rs",
  "scss",
  "sh",
  "swift",
  "ts",
  "tsx",
  "vue",
  "zig",
]);

const imageExtensions = new Set([
  "bmp",
  "gif",
  "ico",
  "jpeg",
  "jpg",
  "png",
  "svg",
  "webp",
]);

const archiveExtensions = new Set([
  "7z",
  "bz2",
  "gz",
  "rar",
  "tar",
  "xz",
  "zip",
]);

const configExtensions = new Set([
  "env",
  "ini",
  "lock",
  "toml",
  "yaml",
  "yml",
]);

const textExtensions = new Set(["md", "mdx", "rst", "txt"]);

function fileTypeIcon(name?: string): LucideIcon {
  if (!name) return File;
  const extension = name.includes(".")
    ? name.split(".").pop()?.toLowerCase() ?? ""
    : "";
  if (codeExtensions.has(extension)) return FileCode2;
  if (extension === "json" || extension === "jsonc") return FileJson;
  if (imageExtensions.has(extension)) return FileImage;
  if (archiveExtensions.has(extension)) return FileArchive;
  if (configExtensions.has(extension)) return FileCog;
  if (textExtensions.has(extension)) return FileText;
  return File;
}

export function FileIcon({
  name,
  size = 16,
  className,
  strokeWidth = 1.75,
}: IconProps & { name?: string }) {
  const Component = fileTypeIcon(name);
  return (
    <Component
      size={size}
      className={className}
      strokeWidth={strokeWidth}
      aria-hidden="true"
    />
  );
}
