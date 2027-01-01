import { token } from "nsh";
// 固定高度预览和可展开区域保留自己的布局，表面与 Card 使用相同令牌。
export function card() {
  return {
    borderRadius: token("card-radius"),
    borderWidth: 1,
    borderColor: token("card-border"),
    backgroundColor: token("card"),
  };
}
