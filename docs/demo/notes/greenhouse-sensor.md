# Greenhouse moisture sensor

A small **capacitive sensor** in each raised bed reports to a *Raspberry Pi* every ten minutes. Readings go to `sensor.log` and the [weather notes](weather.md).

- [x] Calibrate the sensors in dry and wet soil
- [ ] Send an alert when a bed drops below 35 %

| Bed      | Plants          | Moisture |
| :------- | :-------------- | -------: |
| North    | Tomatoes, basil |     62 % |
| South    | Peppers         |     41 % |

## Calibration

```python
def moisture(raw, dry=3100, wet=1350):
    return round((dry - raw) / (dry - wet) * 100)
```

$$
m = \frac{r_{dry} - r}{r_{dry} - r_{wet}} \times 100\,\%
$$

## Data flow

```mermaid
flowchart LR
  S[Sensor] --> P[Raspberry Pi] --> L[(sensor.log)]
```
