import { Button } from "../../../common/Button";

/** An address of something that cannot be done with the sale as it is. */
export function Nothing({ title, text, onBack }: { title: string; text: string; onBack: () => void }) {
  return (
    <div>
      <h1 tabIndex={-1}>{title}</h1>
      <p>{text}</p>
      <Button className="mt-4" onClick={onBack}>Ver la venta</Button>
    </div>
  );
}
