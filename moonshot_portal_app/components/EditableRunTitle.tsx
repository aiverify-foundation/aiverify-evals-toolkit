"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import {
  Editable,
  EditableArea,
  EditableCancel,
  EditableInput,
  EditablePreview,
  EditableSubmit,
  EditableToolbar,
} from "@/components/ui/editable";
import { ApiError, patchBenchmarkRunName } from "@/lib/api";

const NOT_UNIQUE_MESSAGE = "Test name needs to be unique";

export interface EditableRunTitleProps {
  runId: number;
  /** Current saved run name. */
  name: string;
  /** Called with the saved name after a successful PATCH. */
  onRenamed: (newName: string) => void;
  /** Wrapper element for the title (use "h1" on the report page). */
  as?: "h1" | "div";
  className?: string;
  /** data-testid placed on the clickable title text. */
  testId?: string;
}

/**
 * Jira-style inline title editor for a benchmark run built on the shadcn/DiceUI
 * Editable primitive.
 */
export function EditableRunTitle({
  runId,
  name,
  onRenamed,
  as = "div",
  className,
  testId,
}: EditableRunTitleProps) {
  const Tag = as;
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleEditingChange = (nextEditing: boolean) => {
    if (nextEditing) {
      setDraft(name);
      setError(null);
      setIsEditing(true);
    } else if (!isSaving) {
      setIsEditing(false);
    }
  };

  const handleCancel = () => {
    setDraft(name);
    setError(null);
    setIsEditing(false);
  };

  const handleSubmit = async (submittedValue: string) => {
    if (isSaving) return;

    const trimmed = submittedValue.trim();
    if (trimmed === name) {
      setDraft(name);
      setError(null);
      setIsEditing(false);
      return;
    }
    if (!trimmed) {
      setIsEditing(true);
      setError("Test name must not be empty");
      return;
    }

    setIsEditing(true);
    setIsSaving(true);
    try {
      const updated = await patchBenchmarkRunName(runId, trimmed);
      setDraft(updated.name);
      setError(null);
      setIsEditing(false);
      onRenamed(updated.name);
    } catch (err) {
      setIsEditing(true);
      if (err instanceof ApiError && err.status === 409) {
        setError(NOT_UNIQUE_MESSAGE);
      } else {
        setError(
          err instanceof Error ? err.message : "Failed to rename test run"
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Tag className={className}>
      <Editable
        value={isEditing ? draft : name}
        editing={isEditing}
        disabled={isSaving}
        invalid={error != null}
        triggerMode="click"
        onEditingChange={handleEditingChange}
        onValueChange={(next) => {
          setDraft(next);
          if (error) setError(null);
        }}
        onCancel={handleCancel}
        onSubmit={(next) => {
          void handleSubmit(next);
        }}
        className="w-full"
      >
        <EditableArea className="w-full">
          <EditablePreview
            role="button"
            data-testid={testId}
            style={{ font: "inherit", color: "inherit" }}
            className="cursor-text rounded px-1 -mx-1 hover:bg-slate-200/70 transition-colors"
          />
          <EditableInput
            aria-label="Edit test run name"
            disabled={isSaving}
            style={{ font: "inherit", color: "inherit" }}
            className={`w-full rounded border bg-white px-2 py-1 outline-none focus-visible:ring-2 ${
              error
                ? "border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/20"
                : "border-blue-500 focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
            }`}
          />
        </EditableArea>
        <div className="mt-1.5 flex items-start justify-between gap-2 empty:hidden">
          {isEditing && error ? (
            <span
              role="alert"
              className="block text-xs font-medium text-red-600 whitespace-normal"
            >
              {error}
            </span>
          ) : null}
          <EditableToolbar className="ml-auto flex shrink-0 items-center gap-1">
            <EditableSubmit
              aria-label="Save test run name"
              disabled={isSaving}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-100 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
            </EditableSubmit>
            <EditableCancel
              aria-label="Cancel editing test run name"
              disabled={isSaving}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-100 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
            </EditableCancel>
          </EditableToolbar>
        </div>
      </Editable>
    </Tag>
  );
}

export default EditableRunTitle;
