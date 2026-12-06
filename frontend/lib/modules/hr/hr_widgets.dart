import 'package:flutter/material.dart';

import '../../core/auth/auth_service.dart';
import 'hr_service.dart';

class HrStatusBadge extends StatelessWidget {
  final String status;

  const HrStatusBadge({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final normalized = status.toUpperCase();
    final scheme = Theme.of(context).colorScheme;
    Color bg = scheme.surfaceContainerHighest;
    Color fg = scheme.onSurfaceVariant;
    if (const {
      'ACTIVE',
      'APPROVED',
      'PRESENT',
      'COMPLETED',
      'PASSED',
      'ACCEPTED',
      'HIRED',
      'FINALIZED',
    }.contains(normalized)) {
      bg = Colors.green.withValues(alpha: 0.14);
      fg = Colors.green.shade800;
    } else if (const {
      'PENDING',
      'DRAFT',
      'SUBMITTED',
      'PROBATION',
      'OPEN',
      'CALCULATED',
      'OFFERED',
      'SENT',
      'SCREENING',
      'INTERVIEW',
    }.contains(normalized)) {
      bg = Colors.amber.withValues(alpha: 0.18);
      fg = Colors.amber.shade900;
    } else if (const {
      'REJECTED',
      'TERMINATED',
      'EXITED',
      'RESIGNED',
      'CANCELLED',
      'SUSPENDED',
      'FAILED',
      'REVERSED',
      'MISSING_PUNCH',
      'ABSENT',
    }.contains(normalized)) {
      bg = scheme.errorContainer;
      fg = scheme.onErrorContainer;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        normalized,
        style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class HrEmptyOrErrorState extends StatelessWidget {
  final bool loading;
  final String? error;
  final bool isEmpty;
  final String emptyMessage;
  final VoidCallback? onRetry;

  const HrEmptyOrErrorState({
    super.key,
    required this.loading,
    required this.error,
    required this.isEmpty,
    required this.emptyMessage,
    this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (error != null) {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Row(
            children: [
              Icon(
                Icons.error_outline,
                color: Theme.of(context).colorScheme.error,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
              if (onRetry != null)
                TextButton(onPressed: onRetry, child: const Text('Retry')),
            ],
          ),
        ),
      );
    }
    if (isEmpty) {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Center(child: Text(emptyMessage)),
        ),
      );
    }
    return const SizedBox.shrink();
  }
}

enum HrNumberFieldKind { integer, decimal }

class HrSelectOption {
  final String value;
  final String label;

  const HrSelectOption({required this.value, required this.label});
}

class HrFieldSpec {
  final String key;
  final String label;
  final bool required;
  final bool multiline;
  final bool booleanField;
  final bool obscureText;
  final String? initialValue;
  final String? hint;
  final HrNumberFieldKind? numberKind;
  final List<HrSelectOption>? options;

  const HrFieldSpec({
    required this.key,
    required this.label,
    this.required = false,
    this.multiline = false,
    this.booleanField = false,
    this.obscureText = false,
    this.initialValue,
    this.hint,
    this.numberKind,
    this.options,
  });
}

Future<Map<String, List<HrSelectOption>>> loadHrReferenceOptions({
  required AuthService auth,
  required HrService service,
  required Map<String, Map<String, String>> references,
  Map<String, dynamic>? record,
}) async {
  final options = <String, List<HrSelectOption>>{};
  for (final entry in references.entries) {
    final resource = entry.value['resource']!;
    final permission = entry.value['permission']!;
    if (!auth.hasPermission('$permission.read')) continue;

    await service.loadAllRecords(resource);
    if (service.error case final error?) {
      throw StateError(error);
    }

    final rows = service.data[resource] ?? const [];
    final resourceOptions = <HrSelectOption>[];
    for (final row in rows) {
      if (resource == 'grades' &&
          row['status']?.toString().toUpperCase() != 'ACTIVE') {
        continue;
      }
      final id = row['id']?.toString();
      if (id == null || id.isEmpty) {
        continue;
      }
      final code = (row['code'] ?? row['requisition_no'] ?? row['opening_code'])
          ?.toString();
      final name =
          (row['name'] ?? row['title'])?.toString() ??
          (resource == 'employees' ? hrDisplayName(row) : null);
      if (resource != 'employees' &&
          record?['id']?.toString() == id &&
          entry.key != 'grade') {
        continue;
      }
      final label = [
        name,
        if (code != null && code.isNotEmpty) code,
      ].whereType<String>().where((value) => value.isNotEmpty).join(' — ');
      final value = resource == 'grades' ? (code ?? id) : id;
      resourceOptions.add(
        HrSelectOption(value: value, label: label.isEmpty ? value : label),
      );
    }

    final currentValue = record?[entry.key]?.toString();
    if (currentValue != null &&
        currentValue.isNotEmpty &&
        !resourceOptions.any((option) => option.value == currentValue)) {
      resourceOptions.add(
        HrSelectOption(
          value: currentValue,
          label: 'Current value ($currentValue)',
        ),
      );
    }
    options[entry.key] = resourceOptions;
  }
  return options;
}

Future<Map<String, String>?> showHrFormDialog(
  BuildContext context, {
  required String title,
  required List<HrFieldSpec> fields,
  String submitLabel = 'Save',
}) {
  return showDialog<Map<String, String>>(
    context: context,
    builder: (dialogContext) =>
        _HrFormDialog(title: title, fields: fields, submitLabel: submitLabel),
  );
}

class _HrFormDialog extends StatefulWidget {
  final String title;
  final List<HrFieldSpec> fields;
  final String submitLabel;

  const _HrFormDialog({
    required this.title,
    required this.fields,
    required this.submitLabel,
  });

  @override
  State<_HrFormDialog> createState() => _HrFormDialogState();
}

class _HrFormDialogState extends State<_HrFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final Map<String, TextEditingController> _controllers;

  @override
  void initState() {
    super.initState();
    _controllers = <String, TextEditingController>{
      for (final f in widget.fields)
        f.key: TextEditingController(text: f.initialValue ?? ''),
    };
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 440,
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final f in widget.fields)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: f.booleanField
                        ? DropdownButtonFormField<String>(
                            initialValue: _controllers[f.key]!.text.isEmpty
                                ? 'false'
                                : _controllers[f.key]!.text,
                            decoration: InputDecoration(
                              labelText: f.required ? '${f.label} *' : f.label,
                              border: const OutlineInputBorder(),
                            ),
                            items: const [
                              DropdownMenuItem(
                                value: 'true',
                                child: Text('Yes'),
                              ),
                              DropdownMenuItem(
                                value: 'false',
                                child: Text('No'),
                              ),
                            ],
                            onChanged: (value) {
                              _controllers[f.key]!.text = value ?? 'false';
                            },
                          )
                        : f.options != null
                        ? DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: _controllers[f.key]!.text.isEmpty
                                ? (f.required ? null : '')
                                : _controllers[f.key]!.text,
                            decoration: InputDecoration(
                              labelText: f.required ? '${f.label} *' : f.label,
                              border: const OutlineInputBorder(),
                            ),
                            items: [
                              if (!f.required &&
                                  !f.options!.any(
                                    (option) => option.value.isEmpty,
                                  ))
                                const DropdownMenuItem(
                                  value: '',
                                  child: Text('None'),
                                ),
                              for (final option in f.options!)
                                DropdownMenuItem(
                                  value: option.value,
                                  child: Text(
                                    option.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                            ],
                            validator: (value) =>
                                f.required && (value == null || value.isEmpty)
                                ? '${f.label} is required'
                                : null,
                            onChanged: (value) {
                              _controllers[f.key]!.text = value ?? '';
                            },
                          )
                        : TextFormField(
                            controller: _controllers[f.key],
                            maxLines: f.multiline ? 3 : 1,
                            obscureText: f.obscureText,
                            decoration: InputDecoration(
                              labelText: f.required ? '${f.label} *' : f.label,
                              hintText: f.hint,
                              border: const OutlineInputBorder(),
                            ),
                            validator: (value) {
                              final text = value?.trim() ?? '';
                              if (text.isEmpty) {
                                return f.required
                                    ? '${f.label} is required'
                                    : null;
                              }
                              if (f.numberKind == HrNumberFieldKind.integer &&
                                  int.tryParse(text) == null) {
                                return '${f.label} must be a whole number.';
                              }
                              if (f.numberKind == HrNumberFieldKind.decimal) {
                                final parsed = double.tryParse(text);
                                if (parsed == null || !parsed.isFinite) {
                                  return '${f.label} must be a valid number.';
                                }
                              }
                              return null;
                            },
                          ),
                  ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (!_formKey.currentState!.validate()) return;
            final out = <String, String>{};
            for (final entry in _controllers.entries) {
              final val = entry.value.text.trim();
              final field = widget.fields.firstWhere(
                (candidate) => candidate.key == entry.key,
              );
              if (val.isNotEmpty || field.options != null) {
                out[entry.key] = val;
              }
            }
            Navigator.of(context).pop(out);
          },
          child: Text(widget.submitLabel),
        ),
      ],
    );
  }
}

void showHrSnackBar(
  BuildContext context,
  String message, {
  bool isError = false,
}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: isError ? Theme.of(context).colorScheme.error : null,
    ),
  );
}

String hrDisplayName(Map<String, dynamic> emp) {
  final parts = [
    emp['first_name'],
    emp['last_name'],
  ].where((x) => x != null && x.toString().trim().isNotEmpty).toList();
  if (parts.isNotEmpty) return parts.join(' ');
  return emp['employee_no']?.toString() ?? emp['id']?.toString() ?? 'Employee';
}
