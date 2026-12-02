-- 0199: Backfill insurance_required for projects with order_nature='supply'
-- When WO basic details has order_nature = 'supply', set insurance_required = FALSE
-- and insurance_required_remark = 'Supply only selected in Basic Details'

UPDATE projects p
SET insurance_required = FALSE,
    insurance_required_remark = 'Supply only selected in Basic Details'
FROM wo_basic_details wbd
WHERE p.wo_basic_detail_id = wbd.id
  AND wbd.order_nature = 'supply'
  AND (p.insurance_required != FALSE OR p.insurance_required_remark IS DISTINCT FROM 'Supply only selected in Basic Details');