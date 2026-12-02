UPDATE permissions
   SET module_code = 'workflow'
 WHERE permission_key IN (
   'workflow.definition.create',
   'workflow.definition.publish',
   'workflow.definition.read',
   'workflow.task.decide',
   'workflow.task.read'
 );
