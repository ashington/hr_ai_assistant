import pytest
from pydantic import ValidationError

from app.schemas import CriteriaOut, Criterion, CriterionScore, JDGenerateOut


def crit(n):
    return [Criterion(name=f"c{i}", type="must", weight=10) for i in range(n)]


@pytest.mark.parametrize("n", [4, 11])
def test_llm_criteria_must_be_5_to_10(n):
    with pytest.raises(ValidationError):
        CriteriaOut(criteria=crit(n))
    with pytest.raises(ValidationError):
        JDGenerateOut(jd_markdown="x", criteria=crit(n))


def test_llm_criteria_schema_sent_to_model_has_bounds():
    items = CriteriaOut.model_json_schema()["properties"]["criteria"]
    assert items["minItems"] == 5 and items["maxItems"] == 10


def test_evidence_cannot_be_empty():
    with pytest.raises(ValidationError):
        CriterionScore(criterion="Python", score=5, evidence="")
